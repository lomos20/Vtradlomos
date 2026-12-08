const config = {
  appId: 'com.lomstrade.ai',
  appName: 'LomsTrade AI',
  webDir: 'dist',
  server: {
    androidScheme: 'https',
    cleartext: false,
  },
  android: {
    backgroundColor: '#060B16',
    allowMixedContent: false,
  },
  plugins: {
    SplashScreen: {
      launchShowDuration: 1200,
      backgroundColor: '#060B16',
      showSpinner: false,
    },
  },
};

export default config;
