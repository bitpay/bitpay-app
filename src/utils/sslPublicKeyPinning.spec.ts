import fs from 'fs';
import path from 'path';

const root = path.resolve(__dirname, '../..');
const source = fs.readFileSync(
  path.join(
    root,
    'node_modules/react-native-ssl-public-key-pinning/android/src/main/java/com/sslpublickeypinning/SslPublicKeyPinningModule.java',
  ),
  'utf8',
);

it('reads the Android networking callback declared by React Native', () => {
  const networkingModule = fs.readFileSync(
    path.join(
      root,
      'node_modules/react-native/ReactAndroid/src/main/java/com/facebook/react/modules/network/NetworkingModule.kt',
    ),
    'utf8',
  );
  expect(networkingModule).toContain(
    'private var customClientBuilder: com.facebook.react.modules.network.CustomClientBuilder?',
  );
  expect(source).toContain(
    'NetworkingModule.class.getDeclaredField("customClientBuilder")',
  );
  expect(source).toContain(
    'import com.facebook.react.modules.network.CustomClientBuilder;',
  );
  expect(source).toContain('return (CustomClientBuilder) field.get(null);');
});

it('preserves the previous builder and lets initialization errors propagate', () => {
  const initialization = source.slice(
    source.indexOf(
      'private static CustomClientBuilder getPreviousCustomClientBuilder',
    ),
    source.indexOf('public void initialize('),
  );
  expect(initialization).not.toContain('catch');
  expect(initialization).toMatch(
    /if \(previousCustomClientBuilder != null\) \{\s*previousCustomClientBuilder\.apply\(builder\);/,
  );
  expect(initialization).toMatch(
    /NetworkingModule\.setCustomClientBuilder\([\s\S]*isCustomClientBuilderInitialized = true;/,
  );
});
