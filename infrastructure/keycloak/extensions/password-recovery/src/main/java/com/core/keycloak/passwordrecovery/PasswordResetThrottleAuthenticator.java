package com.core.keycloak.passwordrecovery;

import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.List;

import org.keycloak.authentication.AuthenticationFlowContext;
import org.keycloak.authentication.Authenticator;
import org.keycloak.authentication.AuthenticatorFactory;
import org.keycloak.common.util.Time;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.RealmModel;
import org.keycloak.models.SingleUseObjectProvider;
import org.keycloak.models.UserModel;
import org.keycloak.provider.ProviderConfigProperty;
import org.keycloak.services.messages.Messages;
import org.keycloak.models.utils.FormMessage;

public final class PasswordResetThrottleAuthenticator
        implements Authenticator, AuthenticatorFactory {
    public static final String PROVIDER_ID = "core-password-reset-throttle";

    private static final int WINDOW_SECONDS = 900;
    private static final int ACCOUNT_LIMIT = 3;
    private static final int ADDRESS_LIMIT = 20;

    @Override
    public void authenticate(AuthenticationFlowContext context) {
        RealmModel realm = context.getRealm();
        String remoteAddress = context.getConnection().getRemoteAddr();
        if (remoteAddress == null || remoteAddress.isBlank()) {
            context.forkWithSuccessMessage(new FormMessage(Messages.EMAIL_SENT));
            return;
        }

        SingleUseObjectProvider storage = context.getSession().singleUseObjects();
        long window = Time.currentTime() / WINDOW_SECONDS;
        boolean allowed = consume(storage, realm.getId(), "address", remoteAddress, window, ADDRESS_LIMIT);
        UserModel user = context.getUser();
        if (allowed && user != null) {
            allowed = consume(storage, realm.getId(), "account", user.getId(), window, ACCOUNT_LIMIT);
        }
        if (!allowed) {
            context.forkWithSuccessMessage(new FormMessage(Messages.EMAIL_SENT));
            return;
        }

        context.success();
    }

    private boolean consume(
            SingleUseObjectProvider storage,
            String realmId,
            String scope,
            String value,
            long window,
            int limit) {
        String fingerprint = fingerprint(realmId + "\u0000" + scope + "\u0000" + value);
        String prefix = PROVIDER_ID + ":" + fingerprint + ":" + window + ":";
        for (int slot = 0; slot < limit; slot++) {
            if (storage.putIfAbsent(prefix + slot, WINDOW_SECONDS)) {
                return true;
            }
        }
        return false;
    }

    private String fingerprint(String value) {
        try {
            byte[] digest = MessageDigest.getInstance("SHA-256")
                    .digest(value.getBytes(StandardCharsets.UTF_8));
            return Base64.getUrlEncoder().withoutPadding().encodeToString(digest);
        } catch (NoSuchAlgorithmException exception) {
            throw new IllegalStateException("SHA-256 is unavailable", exception);
        }
    }

    @Override
    public void action(AuthenticationFlowContext context) {
        authenticate(context);
    }

    @Override
    public boolean requiresUser() {
        return false;
    }

    @Override
    public boolean configuredFor(KeycloakSession session, RealmModel realm, UserModel user) {
        return true;
    }

    @Override
    public void setRequiredActions(KeycloakSession session, RealmModel realm, UserModel user) {
    }

    @Override
    public String getDisplayType() {
        return "Core password recovery rate limit";
    }

    @Override
    public String getReferenceCategory() {
        return null;
    }

    @Override
    public boolean isConfigurable() {
        return false;
    }

    @Override
    public org.keycloak.models.AuthenticationExecutionModel.Requirement[] getRequirementChoices() {
        return new org.keycloak.models.AuthenticationExecutionModel.Requirement[] {
            org.keycloak.models.AuthenticationExecutionModel.Requirement.REQUIRED
        };
    }

    @Override
    public boolean isUserSetupAllowed() {
        return false;
    }

    @Override
    public String getHelpText() {
        return "Limits password recovery requests by source address and account.";
    }

    @Override
    public List<ProviderConfigProperty> getConfigProperties() {
        return List.of();
    }

    @Override
    public Authenticator create(KeycloakSession session) {
        return new PasswordResetThrottleAuthenticator();
    }

    @Override
    public void close() {
    }

    @Override
    public void init(org.keycloak.Config.Scope config) {
    }

    @Override
    public void postInit(org.keycloak.models.KeycloakSessionFactory factory) {
    }

    @Override
    public String getId() {
        return PROVIDER_ID;
    }
}
