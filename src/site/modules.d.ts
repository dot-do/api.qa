/** What wrangler gives for these imports. See `rules` in wrangler.jsonc. */
declare module '*.ttf' {
  const bytes: ArrayBuffer
  export default bytes
}
declare module '*.wasm' {
  const module: WebAssembly.Module
  export default module
}
