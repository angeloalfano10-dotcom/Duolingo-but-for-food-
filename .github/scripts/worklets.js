// react-native-worklets 0.15 refuses to compile unless told which API version the caller was written for.
const fs = require('fs');
const file = process.argv[2];
const ruby = `
    installer.pods_project.targets.each do |t|
      t.build_configurations.each do |c|
        d = Array(c.build_settings['GCC_PREPROCESSOR_DEFINITIONS'] || ['$(inherited)'])
        c.build_settings['GCC_PREPROCESSOR_DEFINITIONS'] = d + ['WORKLETS_STABLE_API_TARGET=\\\\"0.15.0\\\\"']
      end
    end`;
const text = fs.readFileSync(file, 'utf8');
if (!text.includes('post_install do |installer|')) throw new Error('no post_install in Podfile');
fs.writeFileSync(file, text.replace('post_install do |installer|', m => m + ruby));
