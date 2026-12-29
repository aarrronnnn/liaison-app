'use strict';
/* La configuration du paquet Microsoft Store : celle de package.json,
   plus l'identite donnee par Partner Center. Voir store.yml. */
const b = JSON.parse(JSON.stringify(require('../package.json').build));
b.win.target = [{ target: 'appx', arch: ['x64'] }];
/* ffprobe-static embarque Mac, Linux et Windows : le Store ne prend que Windows. */
b.files = b.files.concat(['!node_modules/ffprobe-static/bin/darwin/**', '!node_modules/ffprobe-static/bin/linux/**', '!node_modules/ffprobe-static/bin/win32/ia32/**']);
b.appx = {
  applicationId: 'Liaison',
  minVersion: '10.0.17763.0',
  maxVersionTested: '10.0.22631.0',
  displayName: 'Liaison',
  identityName: process.env.IDENTITE || 'AaronDamy.Liaison',
  publisher: process.env.EDITEUR || 'CN=24D6EEC6-F403-4247-8069-F4A3AAD5F0FC',
  publisherDisplayName: process.env.NOM_EDITEUR || 'Aaron Damy',
  backgroundColor: '#101216',
  languages: ['fr-FR', 'en-US', 'it-IT', 'es-ES', 'de-DE', 'pt-BR', 'nl-NL'],
  artifactName: 'Liaison-Store-${version}.${ext}'
};
process.stdout.write(JSON.stringify(b, null, 1));
