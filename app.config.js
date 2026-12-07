import { withAppBuildGradle } from 'expo/config-plugins';

const { build: easBuild } = require('./eas.json');
const EAS_PROJECT_ID = 'b24cca70-6ef8-452b-b7ef-fe01ba8a46bb';

function withMaterialComponents(config) {
  return withAppBuildGradle(config, config => {
    const gradle = config.modResults;
    const dependencies = /^dependencies\s*\{/m;
    const material =
      "implementation 'com.google.android.material:material:1.14.0'";

    // react-native-screens declara Material 1.13, anterior a los ajustes para API 35.
    if (!gradle.contents.includes(material)) {
      if (gradle.language !== 'groovy' || !dependencies.test(gradle.contents)) {
        throw new Error('No se encontró el bloque dependencies de Android.');
      }
      gradle.contents = gradle.contents.replace(
        dependencies,
        `$&\n    ${material}`,
      );
    }

    return config;
  });
}

export default ({ config }) => {
  const env = process.env.APP_ENV ?? 'development';

  const isProd = env === 'production';
  const isPreview = env === 'preview';
  const updateChannel = isProd
    ? process.env.GEMA_UPDATE_CHANNEL || easBuild.production.channel
    : isPreview
      ? easBuild.preview.channel
      : undefined;

  return {
    ...config,

    name: isProd ? 'GEMA' : isPreview ? 'GEMA (Preview)' : 'GEMA (Dev)',

    slug: 'gema',

    version: '1.0.128',
    orientation: 'portrait',

    icon: './assets/images/icon.png',
    scheme: 'gema',

    userInterfaceStyle: 'automatic',
    runtimeVersion: { policy: 'fingerprint' },
    updates: {
      enabled: Boolean(updateChannel),
      url: `https://u.expo.dev/${EAS_PROJECT_ID}`,
      checkAutomatically: 'ON_LOAD',
      fallbackToCacheTimeout: 0,
      requestHeaders: updateChannel
        ? { 'expo-channel-name': updateChannel }
        : undefined,
    },

    android: {
      adaptiveIcon: {
        backgroundColor: '#E6F4FE',
        foregroundImage: './assets/images/android-icon-foreground.png',
        backgroundImage: './assets/images/android-icon-background.png',
        monochromeImage: './assets/images/android-icon-monochrome.png',
      },
      predictiveBackGestureEnabled: false,
      blockedPermissions: [
        'android.permission.READ_MEDIA_IMAGES',
        'android.permission.READ_MEDIA_VIDEO',
      ],

      package: isProd
        ? 'pe.rems.gema'
        : isPreview
          ? 'pe.rems.gema.preview'
          : 'pe.rems.gema.dev',
    },

    ios: {
      supportsTablet: true,
      bundleIdentifier: isProd
        ? 'pe.rems.alexpertochecklistapp'
        : isPreview
          ? 'pe.rems.alexpertochecklistapp.preview'
          : 'pe.rems.alexpertochecklistapp.dev',
      infoPlist: {
        NSAppTransportSecurity: {
          NSAllowsArbitraryLoads: true,
        },
      },
    },

    web: {
      output: 'static',
      favicon: './assets/images/favicon.png',
    },

    plugins: [
      'expo-router',
      [
        'expo-location',
        {
          locationWhenInUsePermission:
            'GEMA usa tu ubicación al abrir el checklist de un inmueble con verificación de ubicación habilitada.',
        },
      ],
      [
        'expo-splash-screen',
        {
          image: './assets/images/splash-icon.png',
          imageWidth: 200,
          resizeMode: 'contain',
          backgroundColor: '#ffffff',
          dark: {
            backgroundColor: '#000000',
          },
        },
      ],
      'expo-secure-store',
      [
        'expo-build-properties',
        {
          android: {
            minSdkVersion: 24,
            enableMinifyInReleaseBuilds: true,
            enableShrinkResourcesInReleaseBuilds: true,
            usesCleartextTraffic: true,
          },
        },
      ],
      'expo-web-browser',
      'expo-sqlite',
      withMaterialComponents,
      // Sentry: uploads source maps on EAS build and configures the native SDK
      // [
      //   '@sentry/react-native/expo',
      //   {
      //     organization: process.env.SENTRY_ORG,
      //     project: process.env.SENTRY_PROJECT,
      //   },
      // ],
    ],

    experiments: {
      typedRoutes: true,
      reactCompiler: true,
    },

    extra: {
      router: {},
      eas: {
        projectId: EAS_PROJECT_ID,
      },
    },

    owner: 'remsperu',
  };
};
