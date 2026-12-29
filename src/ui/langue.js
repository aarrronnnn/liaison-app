/* Ne charge que le dictionnaire utile. Avant, chaque fenetre lisait les
   160 Ko d'anglais, meme en francais ou ils ne servent a rien. La page
   recoit sa langue dans son adresse (?lang=it), posee par main.js. */
(function () {
  var m = /[?&]lang=(en|it|es|de|pt|nl)\b/.exec(location.search);
  if (!m) return;
  var l = m[1] === 'en' ? ['en'] : ['en', m[1]];
  for (var i = 0; i < l.length; i++) document.write('<script src="./i18n-' + l[i] + '.js"><\/script>');
})();
