FROM maven:3.9-eclipse-temurin-17 AS build
WORKDIR /workspace
COPY pom.xml .
COPY algorithms algorithms
COPY exhibition-core exhibition-core
COPY server server
RUN --mount=type=cache,target=/root/.m2 mvn -B -ntp package

FROM eclipse-temurin:17-jre
WORKDIR /app
RUN useradd --system --uid 10001 museum && mkdir /app/media && chown museum /app/media
COPY --from=build /workspace/server/target/server-1.0.jar /app/server.jar
USER museum
EXPOSE 8080
ENTRYPOINT ["java","-jar","/app/server.jar"]
