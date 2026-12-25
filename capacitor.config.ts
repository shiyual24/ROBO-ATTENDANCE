import type { CapacitorConfig } from '@capacitor/cli';

const config: CapacitorConfig = {
  appId: 'edu.robotics.attendance',
  appName: 'Robotics Club Attendance',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
  },
  plugins: {
    Geolocation: {
      // Single-shot location check only when marking attendance (never background tracking)
    },
  },
};

export default config;
