FROM maven:3.9.9-eclipse-temurin-21 AS provider-build

WORKDIR /workspace
COPY infrastructure/keycloak/extensions/password-recovery/pom.xml ./pom.xml
COPY infrastructure/keycloak/extensions/password-recovery/src ./src
RUN mvn -B -ntp package

FROM quay.io/keycloak/keycloak:26.3.5

ENV KC_DB=postgres
COPY --from=provider-build /workspace/target/password-recovery-1.0.0.jar /opt/keycloak/providers/password-recovery.jar
RUN /opt/keycloak/bin/kc.sh build
