/**
 * Builds the part of the chat function that comes from the app's own code:
 * src/services/chat-instructions.ts becomes lambda/chat/instructions.mjs.
 *
 * The model's instructions are written once, in src/services/system-prompt.ts.
 * This puts them, and the data they draw on, inside the function, so the
 * service writes its own instructions and no caller can supply them.
 *
 * Run by `npm run build:chat`: before a deploy, and before the local API server.
 */
import { build } from 'vite'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { dirname, resolve } from 'node:path'

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const outDir = resolve(root, 'lambda/chat')

await build({
  root,
  configFile: false,
  logLevel: 'warn',
  publicDir: false,
  build: {
    outDir,
    emptyOutDir: false,
    minify: false,
    target: 'node22',
    lib: {
      entry: resolve(root, 'src/services/chat-instructions.ts'),
      formats: ['es'],
      fileName: () => 'instructions.mjs',
    },
  },
})

// Refuse to hand on a build that doesn't do its job
const { instructionsFor } = await import(pathToFileURL(resolve(outDir, 'instructions.mjs')).href)
const instructions: string = instructionsFor({ stage: 'intake', person: { age: 40 }, situations: [] })
if (!instructions.includes('<role>') || !instructions.includes('"age": 40')) {
  throw new Error('lambda/chat/instructions.mjs was built but does not produce the instructions')
}
console.log(`Built lambda/chat/instructions.mjs (${instructions.length.toLocaleString('en-GB')} characters of instructions)`)
