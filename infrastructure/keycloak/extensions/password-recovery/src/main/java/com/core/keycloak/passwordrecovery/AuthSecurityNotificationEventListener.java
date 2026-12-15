package com.core.keycloak.passwordrecovery;

import com.maxmind.geoip2.DatabaseReader;
import com.maxmind.geoip2.model.CityResponse;
import java.io.File;
import java.net.InetAddress;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.time.Instant;
import java.util.ArrayList;
import java.util.HexFormat;
import java.util.HashMap;
import java.util.List;
import java.util.Map;
import org.jboss.logging.Logger;
import org.keycloak.email.EmailException;
import org.keycloak.email.EmailTemplateProvider;
import org.keycloak.events.Event;
import org.keycloak.events.EventListenerProvider;
import org.keycloak.events.EventType;
import org.keycloak.events.admin.AdminEvent;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.RealmModel;
import org.keycloak.models.UserModel;

public final class AuthSecurityNotificationEventListener implements EventListenerProvider {
    private static final Logger LOG =
            Logger.getLogger(AuthSecurityNotificationEventListener.class);
    private static final String LAST_LOGIN_IP = "core.last_login_ip";
    private static final String LAST_LOGIN_TIME = "core.last_login_time";
    private static final String KNOWN_DEVICES = "core.known_device_hashes";
    private static final String LAST_COUNTRY = "core.last_login_country";
    private static final String LAST_COORDINATES = "core.last_login_coordinates";
    private static final String FAILED_LOGIN_COUNT = "core.failed_login_count";
    private static final String FAILED_LOGIN_SINCE = "core.failed_login_since";
    private static volatile DatabaseReader geoReader;
    private static volatile boolean geoReaderAttempted;

    private final KeycloakSession session;

    public AuthSecurityNotificationEventListener(KeycloakSession session) {
        this.session = session;
    }

    @Override
    public void onEvent(Event event) {
        if (event.getRealmId() == null || event.getUserId() == null) {
            return;
        }

        RealmModel realm = session.realms().getRealm(event.getRealmId());
        if (realm == null) {
            return;
        }
        UserModel user = session.users().getUserById(realm, event.getUserId());
        if (user == null || !user.isEmailVerified() || user.getEmail() == null) {
            return;
        }

        if (event.getType() == EventType.LOGIN_ERROR) {
            recordFailedLogin(user, event);
            return;
        }
        if (event.getType() == EventType.LOGIN) {
            assessLogin(realm, user, event);
            return;
        }

        String title = notificationTitle(event.getType());
        if (title != null) {
            sendNotification(realm, user, event, title);
        }
    }

    private void assessLogin(RealmModel realm, UserModel user, Event event) {
        List<String> reasons = new ArrayList<>();
        String currentIp = event.getIpAddress();
        String previousIp = user.getFirstAttribute(LAST_LOGIN_IP);
        if (currentIp != null && !currentIp.isBlank()) {
            user.setSingleAttribute(LAST_LOGIN_IP, currentIp);
            if (previousIp != null && !previousIp.equals(currentIp)) {
                reasons.add("a new network address");
            }
        }

        String deviceHash = deviceHash();
        if (deviceHash != null) {
            List<String> known = new ArrayList<>(user.getAttributeStream(KNOWN_DEVICES).toList());
            if (!known.isEmpty() && !known.contains(deviceHash)) {
                reasons.add("an unfamiliar browser or device");
            }
            if (!known.contains(deviceHash)) {
                known.add(deviceHash);
                if (known.size() > 10) {
                    known.remove(0);
                }
                user.setAttribute(KNOWN_DEVICES, known);
            }
        }

        GeoLocation location = locate(currentIp);
        if (location != null) {
            String previousCountry = user.getFirstAttribute(LAST_COUNTRY);
            if (previousCountry != null && !previousCountry.equals(location.country())) {
                reasons.add("a new country");
            }
            String previousCoordinates = user.getFirstAttribute(LAST_COORDINATES);
            long previousTime = number(user.getFirstAttribute(LAST_LOGIN_TIME));
            if (previousCoordinates != null && previousTime > 0) {
                String[] pair = previousCoordinates.split(",", 2);
                if (pair.length == 2) {
                    try {
                        double distance = distanceKm(
                                Double.parseDouble(pair[0]), Double.parseDouble(pair[1]),
                                location.latitude(), location.longitude());
                        double hours = (event.getTime() - previousTime) / 3_600_000.0;
                        if (hours > 0 && hours <= 24 && distance >= 500
                                && distance / hours >= 800) {
                            reasons.add("travel faster than expected between recent sign-ins");
                        }
                    } catch (NumberFormatException ignored) {
                        // A stale malformed attribute is replaced below.
                    }
                }
            }
            user.setSingleAttribute(LAST_COUNTRY, location.country());
            user.setSingleAttribute(LAST_COORDINATES,
                    location.latitude() + "," + location.longitude());
        }

        long failuresSince = number(user.getFirstAttribute(FAILED_LOGIN_SINCE));
        long failures = number(user.getFirstAttribute(FAILED_LOGIN_COUNT));
        if (failuresSince > 0 && event.getTime() - failuresSince <= 900_000 && failures >= 3) {
            reasons.add("several recent failed sign-in attempts");
        }
        user.removeAttribute(FAILED_LOGIN_COUNT);
        user.removeAttribute(FAILED_LOGIN_SINCE);
        user.setSingleAttribute(LAST_LOGIN_TIME, Long.toString(event.getTime()));
        if (!reasons.isEmpty()) {
            sendNotification(realm, user, event,
                    "A sign-in to your Core account involved " + String.join(", ", reasons) + ".");
        }
    }

    private void recordFailedLogin(UserModel user, Event event) {
        long since = number(user.getFirstAttribute(FAILED_LOGIN_SINCE));
        long count = since > 0 && event.getTime() - since <= 900_000
                ? number(user.getFirstAttribute(FAILED_LOGIN_COUNT)) : 0;
        user.setSingleAttribute(FAILED_LOGIN_SINCE,
                Long.toString(count == 0 ? event.getTime() : since));
        user.setSingleAttribute(FAILED_LOGIN_COUNT, Long.toString(Math.min(count + 1, 100)));
    }

    private String deviceHash() {
        if (session.getContext().getHttpRequest() == null) {
            return null;
        }
        String agent = session.getContext().getHttpRequest().getHttpHeaders()
                .getHeaderString("User-Agent");
        if (agent == null || agent.isBlank()) {
            return null;
        }
        String language = session.getContext().getHttpRequest().getHttpHeaders()
                .getHeaderString("Accept-Language");
        String fingerprint = agent.substring(0, Math.min(agent.length(), 512)) + "\u0000"
                + (language == null ? "" : language.substring(0, Math.min(language.length(), 128)));
        try {
            return HexFormat.of().formatHex(MessageDigest.getInstance("SHA-256")
                    .digest(fingerprint.getBytes(StandardCharsets.UTF_8)));
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException(exception);
        }
    }

    private static long number(String value) {
        if (value == null) return 0;
        try {
            return Long.parseLong(value);
        } catch (NumberFormatException ignored) {
            return 0;
        }
    }

    private static double distanceKm(double lat1, double lon1, double lat2, double lon2) {
        double dLat = Math.toRadians(lat2 - lat1);
        double dLon = Math.toRadians(lon2 - lon1);
        double arc = Math.pow(Math.sin(dLat / 2), 2)
                + Math.cos(Math.toRadians(lat1)) * Math.cos(Math.toRadians(lat2))
                * Math.pow(Math.sin(dLon / 2), 2);
        return 6371 * 2 * Math.asin(Math.min(1, Math.sqrt(arc)));
    }

    private record GeoLocation(String country, double latitude, double longitude) {}

    private static GeoLocation locate(String ipAddress) {
        if (ipAddress == null || ipAddress.isBlank()) return null;
        boolean ipv4 = ipAddress.matches("([0-9]{1,3}\\.){3}[0-9]{1,3}");
        boolean ipv6 = ipAddress.contains(":") && ipAddress.matches("[0-9a-fA-F:]+");
        if (!ipv4 && !ipv6) {
            return null;
        }
        DatabaseReader reader = geoReader();
        if (reader == null) return null;
        try {
            CityResponse response = reader.city(InetAddress.getByName(ipAddress));
            String country = response.country().isoCode();
            Double latitude = response.location().latitude();
            Double longitude = response.location().longitude();
            return country == null || latitude == null || longitude == null
                    ? null : new GeoLocation(country, latitude, longitude);
        } catch (Exception ignored) {
            // Private, unmapped, and malformed addresses provide no location signal.
            return null;
        }
    }

    private static synchronized DatabaseReader geoReader() {
        if (!geoReaderAttempted) {
            geoReaderAttempted = true;
            String path = System.getenv("CORE_GEOIP_DB_PATH");
            if (path != null && Files.isRegularFile(new File(path).toPath())) {
                try {
                    geoReader = new DatabaseReader.Builder(new File(path)).build();
                } catch (Exception error) {
                    LOG.warn("Could not load the configured GeoIP database");
                }
            } else {
                LOG.warn("GeoIP database is unavailable; country and travel alerts are disabled");
            }
        }
        return geoReader;
    }

    private String notificationTitle(EventType eventType) {
        return switch (eventType) {
            case REGISTER -> "A Core account was created for your email address.";
            case VERIFY_EMAIL -> "Your Core account email address was verified.";
            case UPDATE_PASSWORD -> "Your Core account password was changed.";
            case RESET_PASSWORD -> "Your Core account password was reset.";
            case UPDATE_TOTP -> "A multi-factor authentication method was added.";
            case REMOVE_TOTP -> "A multi-factor authentication method was removed.";
            default -> null;
        };
    }

    private void sendNotification(
            RealmModel realm, UserModel user, Event event, String title) {
        Map<String, Object> attributes = new HashMap<>();
        attributes.put("eventTitle", title);
        attributes.put("eventTime", Instant.ofEpochMilli(event.getTime()).toString());
        attributes.put(
                "ipAddress",
                event.getIpAddress() == null || event.getIpAddress().isBlank()
                        ? "Unavailable"
                        : event.getIpAddress());

        try {
            session.getProvider(EmailTemplateProvider.class)
                    .setRealm(realm)
                    .setUser(user)
                    .send("coreSecurityNotificationSubject", "security-alert.ftl", attributes);
        } catch (EmailException | RuntimeException exception) {
            LOG.warnf(
                    "Could not deliver security notification for event %s to user %s",
                    event.getType(),
                    user.getId());
        }
    }

    @Override
    public void onEvent(AdminEvent event, boolean includeRepresentation) {
    }

    @Override
    public void close() {
    }
}
