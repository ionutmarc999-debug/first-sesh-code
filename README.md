# Raf Garage

Site-ul Raf Garage (detailing auto, Brașov). Pagina principală este o experiență
cinematică, controlată de scroll, care combină clipul existent cu farurile mașinii
și o panteră 3D animată procedural.

## Structură

    index.html                     pagina principală (experiența cinematică)
    detailing*.html, ceramicaauto.html, polishfaruri.html
                                   paginile de servicii (neschimbate)
    contact.html, Cookies.html, confidentialitate.html
                                   paginile existente (neschimbate)

    assets/images/                 fotografiile reale ale atelierului
    assets/cinematic/css/          stilurile paginii principale
    assets/cinematic/js/           regia pe scroll + scena 3D
    assets/panther/                modelul 3D (desktop + variantă mobil)
    assets/vendor/                 three.js și GSAP, găzduite local

Restul folderelor din `assets/` provin din site-ul original (Mobirise) și sunt
păstrate pentru că paginile secundare încă le folosesc.

## Reglaj: momentul în care se aprind farurile

Povestea din hero este sincronizată cu clipul existent de pe YouTube
(`HE3oDxs9hvE`). Când cititorul ajunge la beat-ul 2, clipul este mutat exact
înainte de cadrul în care se aprind farurile, ca lumina de pe ecran să apară în
același moment cu lumina din pagină.

Secunda respectivă se măsoară o singură dată, direct pe clip, și se setează
înainte de `story.js`:

```html
<script>
  window.RAF_CONFIG = {
    headlightAt: 6.0,   // secunda în care se aprind farurile
    headlightLead: 1.4, // cât timp înainte pornește redarea
    loopBackTo: 3.0     // unde revine clipul după ce se termină
  };
</script>
```

Valoarea implicită este `6.0`. Dacă farurile apar prea devreme sau prea târziu
față de scroll, doar aceasta trebuie schimbată.

Dacă playerul YouTube nu poate fi încărcat (rețea blocată, extensii, refuz de
cookie-uri), pagina folosește automat un cadru fix din `assets/images/` și restul
poveștii rămâne neschimbat.

## Performanță

Scena 3D se adaptează la dispozitiv (`low` / `mid` / `high`): pe telefoane
încarcă un model redus (810 KB, ~70k triunghiuri), limitează pixel ratio și
oprește umbrele. Pe desktop folosește modelul complet (1,6 MB, ~199k triunghiuri).
Ambele sunt comprimate Meshopt și se decodează în browser.

Tier-ul poate fi forțat pentru testare:

```html
<script>window.RAF_CONFIG = { tier: 'low' };</script>
```

Randarea se oprește când tab-ul nu este vizibil.

## Accesibilitate

Cu `prefers-reduced-motion: reduce`, pagina devine un document static: fără
scroll-hijack, fără 3D, fără clip video, toate cele șase servicii una sub alta.

## Rulare locală

Este un site static, dar modulele ES și modelul `.glb` au nevoie de un server:

    python3 -m http.server 8000

Apoi deschide <http://localhost:8000>.
