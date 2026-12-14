module.exports = {
  apps: [
    {
      name: 'erp-modelagem-api',
      script: './dist/server.js',
      interpreter: process.execPath,
      cwd: __dirname,
      exec_mode: 'fork',
      instances: 1,
      autorestart: true,
      max_memory_restart: '1G',
      env_production: {
        NODE_ENV: 'production',
      },
    },
  ],
};
