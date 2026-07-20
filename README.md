# PSW Connect Backend

The PSW Connect backend is the REST API for a professional networking and employment platform connecting Personal Support Workers (PSWs) with healthcare employers, agencies, and other professionals.

It powers authentication, profiles, jobs, organizations, community posts, professional connections, conversations, notifications, and reviews for the [PSW Connect frontend](https://github.com/JusticeEnams/PSW-CONNECT-APP-frontend).

## Features

- User registration, email verification, login, and authenticated sessions
- JWT authentication and protected API routes
- Professional profiles and profile images
- Job listing, creation, saving, and applications
- Organization discovery, creation, and following
- Community posts with multiple images, reactions, and comments
- Professional connection requests and responses
- Conversations and direct messages
- Notifications and two-sided reviews
- PostgreSQL health checks and centralized error handling
- CORS, Helmet security headers, request logging, validation, and upload limits

## Built With

- [Node.js](https://nodejs.org/) and [Express](https://expressjs.com/)
- [PostgreSQL](https://www.postgresql.org/) with `pg`
- JSON Web Tokens with `jsonwebtoken`
- Password hashing with `bcryptjs`
- Request validation with `zod`
- Email delivery with `nodemailer`
- File processing with `multer`
- Security and logging with `helmet`, `cors`, and `morgan`

## Getting Started

### Prerequisites

- Node.js and npm
- PostgreSQL
- A PSW Connect database with the base platform schema installed

> **Database note:** The SQL files currently included in `database/migrations/` are incremental media migrations (`003` through `005`). They reference tables from the base schema and cannot initialize an empty database by themselves.

### Installation

1. Clone the repository:

   ```bash
   git clone https://github.com/JusticeEnams/PSW-CONNECT-APP-backend.git
   cd PSW-CONNECT-APP-backend
   ```

2. Install dependencies:

   ```bash
   npm install
   ```

3. Copy the environment template:

   ```bash
   cp .env.example .env
   ```

   On Windows PowerShell, use:

   ```powershell
   Copy-Item .env.example .env
   ```

4. Update `.env` with your database credentials, JWT secret, frontend URL, and email settings.

5. Start the development server:

   ```bash
   npm run dev
   ```

The API runs at `http://localhost:5000` by default.

## Environment Variables

| Variable | Description |
| --- | --- |
| `NODE_ENV` | Runtime environment, such as `development` or `production` |
| `PORT` | HTTP server port; defaults to `5000` |
| `FRONTEND_URL` | Allowed frontend origin and base URL for verification links |
| `DATABASE_URL` | PostgreSQL connection string |
| `DB_HOST`, `DB_PORT`, `DB_NAME`, `DB_USER`, `DB_PASSWORD` | Alternative individual PostgreSQL settings |
| `JWT_SECRET` | Secret used to sign and verify access tokens |
| `JWT_EXPIRES_IN` | Access-token lifetime; defaults to `15m` |
| `EMAIL_TRANSPORT` | Set to `json` for local email testing without delivery |
| `SMTP_SERVICE` | Optional predefined Nodemailer email service |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_SECURE` | Custom SMTP server settings |
| `SMTP_USER`, `SMTP_PASS` | SMTP credentials |
| `EMAIL_FROM` | Sender displayed on outgoing email |

Never commit `.env` or real credentials. Use a strong, randomly generated `JWT_SECRET` in deployed environments.

## Available Scripts

| Command | Description |
| --- | --- |
| `npm run dev` | Start the API with automatic reload using Nodemon |
| `npm start` | Start the API with Node.js |
| `npm run seed` | Load reference data when the corresponding seed SQL is available |
| `npm run migrate:post-media` | Run the post-media migration helper |
| `npm run test:platform` | Run the platform smoke-test script against a configured test database |

## API Overview

| Base path | Purpose |
| --- | --- |
| `/api/health` | Application and database health checks |
| `/api/auth` | Registration, verification, login, and current-user access |
| `/api/jobs` | Authenticated job listings |
| `/api/profile` | Profile details, sections, and profile picture |
| `/api/organizations` | Organizations and follows |
| `/api/posts` | Posts, images, reactions, and comments |
| `/api/network` | Professional network discovery and connections |
| `/api/conversations` | Conversations and messages |
| `/api/notifications` | User notifications |
| `/api/reviews` | Worker and employer reviews |

Most platform routes require an access token:

```http
Authorization: Bearer <access-token>
```

## Project Structure

```text
backend/
|-- database/
|   `-- migrations/   # Incremental PostgreSQL migrations
|-- scripts/          # Migration, seed, and smoke-test utilities
|-- src/
|   |-- config/       # Database configuration
|   |-- controllers/  # Request handlers and platform logic
|   |-- middleware/   # Authentication, errors, and uploads
|   |-- routes/       # Express route definitions
|   |-- services/     # External services such as email
|   |-- app.js        # Express application configuration
|   `-- server.js     # HTTP server entry point
|-- .env.example      # Safe configuration template
`-- package.json
```

## Health Checks

After starting the server, check the API process:

```text
GET http://localhost:5000/api/health
```

Check PostgreSQL connectivity:

```text
GET http://localhost:5000/api/health/db
```

## Production Considerations

Before deploying, use managed secrets, a restricted production database account, TLS, database backups, rate limiting, refresh-token rotation or hardened session storage, transactional email, file scanning, monitoring, automated tests, and a reviewed migration process. Configure `FRONTEND_URL` to the deployed frontend origin.

## Contributing

Contributions are welcome. Fork the repository, create a focused branch, test the change against a non-production database, and open a pull request with a clear description of the behavior and any schema or environment changes.

## Status

PSW Connect is under active development. API contracts and database requirements may evolve as the platform grows.
