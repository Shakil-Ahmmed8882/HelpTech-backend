# HelpTech — Backend

An API for knowledge sharing, community relationships, premium access and content moderation.

[Frontend repository](https://github.com/Shakil-Ahmmed8882/HelpTech-frontend-) · [Hosted application](https://help-tech-client.vercel.app/)

## Overview

The Node.js/Express backend of HelpTech supports a knowledge-sharing community with user-generated content, engagement, account relationships and access-controlled premium content. Persistent data is managed with MongoDB and Mongoose.

## Business Problem

A content community needs more than basic posts: it needs governed publishing, social relationships, voting and discussions, access rules and administrative oversight.

## My Contributions

- Designed and built the full-stack course project independently.
- Implemented content management and social relationship workflows such as voting, comments and following.
- Designed premium-content access controls and payment-related functionality.
- Implemented administrator-facing moderation and platform management.
- Integrated the API with the separate frontend application.

## Key Capabilities

- JWT-based account authentication and role-aware operations.
- Post/category management and content discovery.
- Voting, commenting and user-follow relationships.
- Premium-content access and payment-related workflows.
- Administrative user and content moderation.

**Project status:** Course/personal project. Payment and recurring-subscription behavior have not been validated for production. No production revenue or usage claims are made.

## Architecture & Technical Decisions

~~~mermaid
flowchart LR
    Client[Next.js frontend] --> API[Express REST API]
    API --> Guard[Authentication and access checks]
    Guard --> Domain[Posts, relationships, premium access]
    Domain --> DB[(MongoDB / Mongoose)]
    Domain --> Payment[Payment integration]
~~~

- **Social data relationships:** Model users, posts, comments, votes and following relationships explicitly.
- **Premium access:** Separate public content access from protected content workflows.
- **Platform moderation:** Use role-aware authorization for administrative management.

### Existing database design reference

![ERdiagram](https://raw.githubusercontent.com/Shakil-Ahmmed8882/HelpTech-backend/refs/heads/main/assets/image/ERdiagram.png)

![Collections](https://raw.githubusercontent.com/Shakil-Ahmmed8882/HelpTech-backend/refs/heads/main/assets/image/collections.png)

## Technology Stack

Node.js · Express · TypeScript · MongoDB · Mongoose · JWT · bcryptjs · Zod · Nodemailer · SSLCommerz integration library

## Application Screenshots

See the [frontend repository](https://github.com/Shakil-Ahmmed8882/HelpTech-frontend-) for existing application screenshots.

## Live Demo & Walkthrough

- [Hosted frontend](https://help-tech-client.vercel.app/)
- Backend demo and walkthrough video: pending verification.

## Case Study

A separate public case study is planned; a publication link will be added once available.

## Related Repositories

[HelpTech — Frontend](https://github.com/Shakil-Ahmmed8882/HelpTech-frontend-)

## Local Setup

Prerequisites: Node.js, npm and a development MongoDB database. Create an ignored local `.env` using the backend configuration and set the database URL, JWT secrets, server/client URLs and test payment settings as needed. Use sandbox credentials only.

~~~bash
npm install
npm run dev
~~~

Commands: `npm run build` · `npm start` · `npm run lint`. The default test script is a placeholder; no passing test suite or coverage is claimed.

Setup commands are based on the repository scripts; a fresh installation and test run have not been verified in this documentation pass.

## API Domains

Authentication and accounts, posts and categories, comments and votes, following relationships, premium/payment-related functionality and administrative moderation. The current route definitions are the authoritative source for request paths and permission requirements.

