/** @type {import('jest').Config} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  roots: ['<rootDir>/src'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  clearMocks: true,
  verbose: true,
  setupFiles: ['dotenv/config', '<rootDir>/src/test/setup.ts'],
  // Increase timeout for integration tests that call Supabase
  testTimeout: 30000,
};
