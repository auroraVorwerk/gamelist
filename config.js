// 1) Firebase: dieselbe Datenbank wie Movielist, die Spiele liegen darin in einem eigenen Bereich.
window.FIREBASE_CONFIG = {
  apiKey: "AIzaSyA1opxMeSJG7QkooD_XMM3sRl95iL7oxAc",
  authDomain: "movielist-ebdb9.firebaseapp.com",
  databaseURL: "https://movielist-ebdb9-default-rtdb.europe-west1.firebasedatabase.app",
  projectId: "movielist-ebdb9",
  storageBucket: "movielist-ebdb9.firebasestorage.app",
  messagingSenderId: "752250511885",
  appId: "1:752250511885:web:34b2d541067618d622ab44"
};
window.DB_PATH = "movielist/gamelist";

// 2) RAWG (Spielesuche): kostenloser Schlüssel von rawg.io/apidocs.
//    Kann leer bleiben, dann fragt die App einmal danach und merkt ihn sich für euch beide.
window.RAWG_KEY = "";
