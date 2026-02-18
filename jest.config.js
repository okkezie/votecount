/** @type {import('ts-jest').JestConfigWithTsJest} */
module.exports = {
  preset: 'ts-jest',
  testEnvironment: 'node',
  // Tests in root __tests__/ folder (standard Jest structure, separate from src app code)
  roots: ['<rootDir>'],
  testMatch: ['**/__tests__/**/*.test.ts'],
  collectCoverage: true,
  coverageDirectory: 'coverage',
  coverageReporters: ['text', 'lcov'],
  // Ignore app code + deps in coverage
  coveragePathIgnorePatterns: ['/node_modules/', '/dist/', '/__tests__/'],
  // Clear chain.json before/after tests for isolation
  setupFilesAfterEnv: ['<rootDir>/__tests__/test-setup.ts'],
};
