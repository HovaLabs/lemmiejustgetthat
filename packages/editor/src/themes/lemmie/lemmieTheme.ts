import {defineTheme} from '@astryxdesign/core/theme'
import {neutralTheme} from '@astryxdesign/theme-neutral'

// The editor is light only, so each pair repeats its light value.
const both = (color: string): [string, string] => [color, color]

export const lemmieTheme = defineTheme({
  name: 'lemmie',
  extends: neutralTheme,
  typography: {
    body: {family: 'Outfit Variable', fallbacks: 'system-ui, sans-serif'},
    heading: {family: 'Outfit Variable', fallbacks: 'system-ui, sans-serif'},
  },
  tokens: {
    '--color-accent': both('#141513'),
    '--color-text-primary': both('#141513'),
    '--color-text-secondary': both('#5a5e57'),
    '--color-background-surface': both('#ffffff'),
    '--color-background-muted': both('#eff1ed'),
    '--radius-element': '0.75rem',
    '--radius-container': '1.25rem',
    '--radius-page': '1.75rem',
  },
  components: {
    button: {base: {borderRadius: '9999px'}},
  },
})
