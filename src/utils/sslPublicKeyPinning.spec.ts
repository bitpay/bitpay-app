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

it('preserves the Android networking callback when initializing pinning', () => {
  expect(source).toContain(
    'import com.facebook.react.modules.network.CustomClientBuilder;',
  );
  expect(source).toContain('return (CustomClientBuilder) field.get(null);');
  expect(source).toContain('previousCustomClientBuilder.apply(builder);');
});
