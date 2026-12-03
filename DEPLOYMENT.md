# Docker deployment

## Render

The Render Blueprint in `render.yaml` deploys the `main` branch using the
repository's Dockerfile in Ohio, matching the Neon database region. Render
waits for GitHub checks to pass before deploying. It uses Render's free
web-service plan by default;
free services may spin down when idle. Change the plan in Render if you need an
always-on service.

When creating the Blueprint:

1. Connect this repository and select `render.yaml`.
2. Set `DATABASE_URL` to the Neon connection string in the Render environment
   settings. Keep it secret; do not commit it. Use the SSL-enabled URL provided
   by Neon.
3. Set `ADMIN_CORS_ORIGIN` to the comma-separated origins of the admin frontend.
4. Keep the generated `JWT_SECRET`; do not replace it with a committed value.

The container applies committed Drizzle migrations before starting the API.
Render's health check uses `/health`, which also checks the database connection.

## Local Docker

The Dockerfile builds the production API image. The existing
`docker-compose.yml` starts only the local PostgreSQL development database;
the API can be run separately with the environment variables from `.env`.
