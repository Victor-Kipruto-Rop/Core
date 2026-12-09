package com.core.keycloak.passwordrecovery;

import org.keycloak.events.Event;
import org.keycloak.events.EventListenerProvider;
import org.keycloak.events.EventType;
import org.keycloak.events.admin.AdminEvent;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.RealmModel;
import org.keycloak.models.UserModel;

public final class PasswordResetSessionRevocationEventListener implements EventListenerProvider {
    private final KeycloakSession session;

    public PasswordResetSessionRevocationEventListener(KeycloakSession session) {
        this.session = session;
    }

    @Override
    public void onEvent(Event event) {
        if (event.getType() != EventType.UPDATE_PASSWORD
                || event.getRealmId() == null
                || event.getUserId() == null) {
            return;
        }

        RealmModel realm = session.realms().getRealm(event.getRealmId());
        if (realm == null) {
            return;
        }

        UserModel user = session.users().getUserById(realm, event.getUserId());
        if (user != null) {
            session.sessions().removeUserSessions(realm, user);
            session.sessions().getOfflineUserSessionsStream(realm, user)
                    .toList()
                    .forEach(offline -> session.sessions().removeOfflineUserSession(realm, offline));
        }
    }

    @Override
    public void onEvent(AdminEvent event, boolean includeRepresentation) {
    }

    @Override
    public void close() {
    }
}
