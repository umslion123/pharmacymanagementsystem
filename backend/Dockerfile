# Builds and runs the backend in a container (used by Render, Railway or any Docker host).
# Build context is this folder (backend/).

# ---- Stage 1: build the jar ------------------------------------------------
FROM maven:3.9-eclipse-temurin-26-alpine AS build
WORKDIR /build

# Download dependencies first so this layer is cached until pom.xml changes.
COPY pom.xml .
RUN mvn -B -ntp -q dependency:go-offline || true

COPY src ./src
# Tests run on your computer (IntelliJ); skipping them here keeps deploys fast.
RUN mvn -B -ntp -q package -DskipTests

# ---- Stage 2: small runtime image -------------------------------------------
FROM eclipse-temurin:26-jre
WORKDIR /app

RUN useradd --system --uid 10001 --no-create-home pharmacy
COPY --from=build /build/target/*.jar /app/app.jar
USER pharmacy

# Keep memory modest so it fits the 512 MB free instances.
ENV JAVA_TOOL_OPTIONS="-XX:MaxRAMPercentage=65 -XX:+UseSerialGC -Xss512k"
ENV SPRING_PROFILES_ACTIVE=prod

EXPOSE 8080
ENTRYPOINT ["java", "-jar", "/app/app.jar"]
