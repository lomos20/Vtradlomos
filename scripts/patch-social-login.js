import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const target = path.join(__dirname, '../node_modules/@capgo/capacitor-social-login/android/build.gradle');
if (fs.existsSync(target)) {
  let content = fs.readFileSync(target, 'utf8');
  content = content.replace(/'androidx.browser:browser:1.9.0'/g, "'androidx.browser:browser:1.8.0'");
  content = content.replace(/"androidx\.browser:browser:1.9\.0"/g, '"androidx.browser:browser:1.8.0"');
  fs.writeFileSync(target, content, 'utf8');
  console.log('Successfully patched @capgo/capacitor-social-login to use androidx.browser:browser:1.8.0');
}
