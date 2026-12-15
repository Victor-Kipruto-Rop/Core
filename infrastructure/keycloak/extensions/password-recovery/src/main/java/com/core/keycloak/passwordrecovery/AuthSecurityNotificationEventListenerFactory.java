package com.core.keycloak.passwordrecovery;

import org.keycloak.events.EventListenerProvider;
import org.keycloak.events.EventListenerProviderFactory;
import org.keycloak.models.KeycloakSession;
import org.keycloak.models.KeycloakSessionFactory;

public final class AuthSecurityNotificationEventListenerFactory
        implements EventListenerProviderFactory {
    public static final String PROVIDER_ID = "core-auth-security-notifications";

    @Override
    public EventListenerProvider create(KeycloakSession session) {
        return new AuthSecurityNotificationEventListener(session);
    }

    @Override
    public void init(org.keycloak.Config.Scope config) {
    }

    @Override
    public void postInit(KeycloakSessionFactory factory) {
    }

    @Override
    public void close() {
    }

    @Override
    public String getId() {
        return PROVIDER_ID;
    }
}
