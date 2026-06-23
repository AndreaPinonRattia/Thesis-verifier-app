const { getDefaultConfig } = require('expo/metro-config');
const path = require('path');

const projectRoot = __dirname;
const config = getDefaultConfig(projectRoot);

config.resolver.unstable_enablePackageExports = true;

const LIB_PKG_SEGMENT = path.join('offline-verification-lib', 'src');

config.resolver.resolveRequest = (context, moduleName, platform) => {
  const isRelative = moduleName.startsWith('./') || moduleName.startsWith('../');
  const isFromLib = context.originModulePath.includes(LIB_PKG_SEGMENT);
  if (moduleName.endsWith('.js') && isRelative && isFromLib) {
    try {
      return context.resolveRequest(context, moduleName.slice(0, -3) + '.ts', platform);
    } catch {
      // Not a .ts file
    }
  }
  return context.resolveRequest(context, moduleName, platform);
};

module.exports = config;