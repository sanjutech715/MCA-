const express = require('express');
const { createApp, initializeDatabase } = require('../server');

const app = express();
const { app: routes } = createApp();
let initialization;

function initializeForDeployment() {
  if (!process.env.DATABASE_URL) {
    throw new Error('DATABASE_URL must point to a persistent PostgreSQL database');
  }
  if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 16) {
    throw new Error('JWT_SECRET must be configured with at least 16 characters');
  }
  return initializeDatabase();
}

app.use((req, res, next) => {
  if (!initialization) {
    initialization = Promise.resolve()
      .then(initializeForDeployment)
      .catch((error) => {
        initialization = undefined;
        throw error;
      });
  }
  initialization
    .then(() => next())
    .catch((error) => {
      console.error('[Deployment API] Initialization failed:', error);
      res.status(503).json({
        error: 'Tournament API is not configured. Set DATABASE_URL, JWT_SECRET, and initial ADMIN_PASS in the deployment environment.',
      });
    });
});

app.use(routes);

module.exports = (req, res) => {
  const url = req.url || '/';
  if (url !== '/api' && !url.startsWith('/api/')) {
    req.url = `/api${url.startsWith('/') ? url : `/${url}`}`;
  }
  return app(req, res);
};
