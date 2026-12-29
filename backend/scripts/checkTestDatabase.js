import { testDatabaseUri } from '../test/database.js'

try {
  testDatabaseUri()
} catch (error) {
  console.error(error.message)
  process.exitCode = 1
}
