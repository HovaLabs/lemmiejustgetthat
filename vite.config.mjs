import { defineConfig } from 'vite'

export default defineConfig({
  root: 'packages/editor',
  build: {
    outDir: '../../dist/editor',
    emptyOutDir: true,
    rolldownOptions: {
      // This is a client-only editor. Library RSC directives have no runtime role.
      onwarn(warning, warn) {
        if (warning.code === 'MODULE_LEVEL_DIRECTIVE' && warning.message.includes('use client')) return
        warn(warning)
      },
      output: {
        codeSplitting: { groups: [
          {name:'astryx', test:/node_modules\/@astryxdesign\//},
          {name:'react', test:/node_modules\/(react|react-dom|scheduler)\//}
        ] }
      }
    }
  }
})
