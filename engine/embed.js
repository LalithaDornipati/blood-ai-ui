// Writes the compiled engine into a TypeScript file, so that every bundler can load it as it is.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname } from 'node:path'

const [from, to] = process.argv.slice(2)
const wasm = readFileSync(from)
mkdirSync(dirname(to), { recursive: true })
writeFileSync(to, `// Made by engine/build.sh from the Blood code in engine/. Do not edit.\nexport const WASM: string = '${wasm.toString('base64')}'\n`)
console.log(`${to}: ${(wasm.length / 1024).toFixed(1)} KB of WebAssembly`)
