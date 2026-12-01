import {
  AndroidConfig,
  withAndroidStyles,
  withAppBuildGradle,
} from 'expo/config-plugins';

function withEdgeToEdgeTheme(config) {
  return withAndroidStyles(config, config => {
    const items = {
      'android:navigationBarColor': '@color/rn_edge_to_edge_navigation_bar',
      'android:windowLayoutInDisplayCutoutMode':
        '@integer/rn_edge_to_edge_cutout_mode',
    };

    for (const [name, value] of Object.entries(items)) {
      config.modResults = AndroidConfig.Styles.assignStylesValue(
        config.modResults,
        {
          add: true,
          name,
          value,
          parent: AndroidConfig.Styles.getAppThemeGroup(),
        },
      );
    }

    return config;
  });
}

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

  return {
    ...config,

    name: isProd ? 'GEMA' : isPreview ? 'GEMA (Preview)' : 'GEMA (Dev)',

    slug: 'gema',

    version: '1.0.128',
    orientation: 'portrait',

    icon: './assets/images/icon.png',
    scheme: 'gema',

    userInterfaceStyle: 'automatic',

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
            // El AAR precompilado de React Native no incluye el parche de WindowUtil.
            buildReactNativeFromSource: true,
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
      withEdgeToEdgeTheme,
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
        projectId: 'b24cca70-6ef8-452b-b7ef-fe01ba8a46bb',
      },
    },

    owner: 'remsperu',
  };
};
