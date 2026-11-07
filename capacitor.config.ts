import type { CapacitorConfig } from '@capacitor/cli'

const config: CapacitorConfig = {
  appId: 'app.kaasu',
  appName: 'Kaasu',
  webDir: 'dist',
  plugins: { SystemBars: { style: 'DARK' } },
}

export default config
