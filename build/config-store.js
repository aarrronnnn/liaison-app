'use strict';
/* La configuration du paquet Microsoft Store : celle de package.json,
   plus l'identite donnee par Partner Center. Voir store.yml. */
const b = JSON.parse(JSON.stringify(require('../package.json').build));
b.win.target = [{ target: 'appx', arch: ['x64'] }];
b.appx = {
  applicationId: 'Liaison',
  displayName: 'Liaison',
  identityName: process.env.IDENTITE || 'Liaison.Essai',
  publisher: process.env.EDITEUR || 'CN=00000000-0000-0000-0000-000000000000',
  publisherDisplayName: process.env.NOM_EDITEUR || 'Liaison',
  backgroundColor: '#101216',
  languages: ['fr-FR', 'en-US', 'it-IT', 'es-ES', 'de-DE', 'pt-BR', 'nl-NL'],
  artifactName: 'Liaison-Store-${version}.${ext}'
};
process.stdout.write(JSON.stringify(b, null, 1));
