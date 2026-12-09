module.exports = {
  apps: [
    {
      name: "travel-os-site",
      script: './dist/server/entry.mjs',
      cwd: __dirname + '/../..',
      instances: 1,
      exec_mode: 'fork',
      autorestart: true,
      max_restarts: 10,
      min_uptime: '5s',
      env: {
        NODE_ENV: 'production',
        HOST: '127.0.0.1',
        PORT: 4321,
      },
    },
  ],
};
