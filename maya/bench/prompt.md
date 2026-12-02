Add input validation and tests to this fixture.

1. Every exported function in `packages/api/*.js` and `packages/cli/*.js` must throw a `TypeError` when an argument has the wrong type (arrays, objects, strings, numbers as each function expects). Keep the existing behaviour on valid input.
2. Add a `node:test` test file next to every module (`<module>.test.js`) covering one good-input case and one `assert.throws(..., TypeError)` case per function.
3. Write `CHANGELOG.md` at the fixture root from the diff of what you changed.
4. Run the full suite (`npm test`) and report the result before you finish.
