const GAME_DATA = {
  stations: {
    S1: {
      id: "S1",
      title: "Stanoviště 1 – Kvíz",
      type: "choice", // výběr z možností
      introImage: "S1_0",
      pointsPerQuestion: 3,
      questions: [
        {
          id: "S1A",
          image: "S1A",
          limitSec: 90, // 1:30
          options: [
            { text: "16. století", correct: false },
            { text: "17. století", correct: true },
            { text: "18. století", correct: false },
            { text: "19. století", correct: false }
          ]
        },
        {
          id: "S1B",
          image: "S1B",
          limitSec: 90,
          options: [
            { text: "John Williams", correct: false },
            { text: "Howard Shore", correct: false },
            { text: "Hans Zimmer", correct: true },
            { text: "Ennio Morricone", correct: false }
          ]
        },
        {
          id: "S1C",
          image: "S1C",
          limitSec: 90,
          options: [
            { text: "Velká Británie", correct: false },
            { text: "USA", correct: false },
            { text: "Kanada", correct: false },
            { text: "Austrálie", correct: true }
          ]
        },
        {
          id: "S1D",
          image: "S1D",
          limitSec: 90,
          options: [
            { text: "Španělsko", correct: true },
            { text: "USA", correct: false },
            { text: "Francie", correct: false },
            { text: "Řecko", correct: false }
          ]
        },
        {
          id: "S1E",
          image: "S1E",
          limitSec: 90,
          options: [
            { text: "Veselý", correct: false },
            { text: "Horák", correct: false },
            { text: "Kučera", correct: true },
            { text: "Hájek", correct: false }
          ]
        }
      ]
    },

    S2: {
      id: "S2",
      title: "Stanoviště 2 – Hledání věcí",
      type: "choice",
      introImage: "S2_0",
      pointsPerQuestion: 5,
      questions: [
        {
          id: "S2A",
          image: "S2A",
          limitSec: 120, // 2:00
          options: [
            { text: "kari", correct: false },
            { text: "koberec", correct: false },
            { text: "kočka", correct: false },
            { text: "kolo", correct: false },
            { text: "lampion", correct: false },
            { text: "lucerna", correct: false },
            { text: "pes", correct: true },
            { text: "pomeranč", correct: false }
          ]
        },
        {
          id: "S2B",
          image: "S2B",
          limitSec: 120,
          options: [
            { text: "jeřáb", correct: false },
            { text: "kolečko", correct: false },
            { text: "kužel", correct: false },
            { text: "lešení", correct: false },
            { text: "míchačka", correct: true },
            { text: "nakladač", correct: false },
            { text: "paleta", correct: false },
            { text: "tramvaj", correct: false }
          ]
        },
        {
          id: "S2C",
          image: "S2C",
          limitSec: 120,
          options: [
            { text: "houpačka", correct: false },
            { text: "kočárek", correct: false },
            { text: "kolotoč", correct: false },
            { text: "lampa", correct: false },
            { text: "okno", correct: false },
            { text: "pařez", correct: true },
            { text: "pes", correct: false },
            { text: "pískoviště", correct: false }
          ]
        }
      ]
    },

    S3: {
      id: "S3",
      title: "Stanoviště 3 – Šifry",
      type: "text", // textové pole
      introImage: "S3_0",
      pointsPerQuestion: 8,
      questions: [
        {
          id: "S3A",
          image: "S3A",
          limitSec: 300, // 5:00
          answer: "4525",
          hint: "Hledáte čísla napsané v textu."
        },
        {
          id: "S3B",
          image: "S3B",
          limitSec: 300, // 5:00
          answer: "zima",
          hint: "K přečtení písmen, použíte číselnou klávesnici na mobilu."
        }
      ]
    },

    S4: {
      id: "S4",
      title: "Stanoviště 4 – Osmisměrka",
      type: "choice",
      introImage: "S4_0",
      pointsPerQuestion: 15,
      questions: [
        {
          id: "S4A",
          image: "S4A",
          limitSec: 240, // 4:00
          options: [
            { text: "broskev", correct: false },
            { text: "citron", correct: false },
            { text: "fík", correct: false },
            { text: "jablko", correct: false },
            { text: "jahoda", correct: false },
            { text: "mango", correct: false },
            { text: "papája", correct: false },
            { text: "pomeranč", correct: true }
          ]
        }
      ]
    }
  },

  duelIntroImage: "duel_00",
  duelGuessLimitSec: 30,
  duelAcceptLimitSec: 45,
  duels: [
    { id: "duel01", image: "duel01", answer: 1941 },
    { id: "duel02", image: "duel02", answer: 403 },
    { id: "duel03", image: "duel03", answer: 500 },
    { id: "duel04", image: "duel04", answer: 665 },
    { id: "duel05", image: "duel05", answer: 64 },
    { id: "duel06", image: "duel06", answer: 6900 },
    { id: "duel07", image: "duel07", answer: 255 },
    { id: "duel08", image: "duel08", answer: 1300 },
    { id: "duel09", image: "duel09", answer: 115 },
    { id: "duel10", image: "duel10", answer: 300 },
    { id: "duel11", image: "duel11", answer: 1702 },
    { id: "duel12", image: "duel12", answer: 244 },
    { id: "duel13", image: "duel13", answer: 14 },
    { id: "duel14", image: "duel14", answer: 150 },
    { id: "duel15", image: "duel15", answer: 401 },
    { id: "duel16", image: "duel16", answer: 315 },
    { id: "duel17", image: "duel17", answer: 770 },
    { id: "duel18", image: "duel18", answer: 5360 },
    { id: "duel19", image: "duel19", answer: 234 },
    { id: "duel20", image: "duel20", answer: 564 },
    { id: "duel21", image: "duel21", answer: 266 },
    { id: "duel22", image: "duel22", answer: 1098 },
    { id: "duel23", image: "duel23", answer: 8237 },
    { id: "duel24", image: "duel24", answer: 1917 },
    { id: "duel25", image: "duel25", answer: 127 },
    { id: "duel26", image: "duel26", answer: 65 },
    { id: "duel27", image: "duel27", answer: 489 },
    { id: "duel28", image: "duel28", answer: 829 },
    { id: "duel29", image: "duel29", answer: 111 },
    { id: "duel30", image: "duel30", answer: 8851 },
    { id: "duel31", image: "duel31", answer: 190 },
    { id: "duel32", image: "duel32", answer: 887 },
    { id: "duel33", image: "duel33", answer: 66 },
    { id: "duel34", image: "duel34", answer: 245 },
    { id: "duel35", image: "duel35", answer: 660 },
    { id: "duel36", image: "duel36", answer: 510 },
    { id: "duel37", image: "duel37", answer: 516 },
    { id: "duel38", image: "duel38", answer: 1065 },
    { id: "duel39", image: "duel39", answer: 493 },
    { id: "duel40", image: "duel40", answer: 2917 }
  ]
};

// Pomocná funkce: načte images/<nazev>.png, a pokud soubor ještě neexistuje, vytvoří zástupnou kartu
function renderGameImage(container, imageCode) {
  if (!container || container.dataset.currentImage === imageCode) return;
  container.dataset.currentImage = imageCode;

  const placeholderSvg = `data:image/svg+xml;utf8,${encodeURIComponent(
    `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="360">
      <rect width="100%" height="100%" fill="#0f172a"/>
      <rect x="12" y="12" width="576" height="336" rx="16" fill="#1e293b" stroke="#334155" stroke-width="3"/>
      <text x="50%" y="46%" fill="#10b981" font-family="sans-serif" font-size="36" font-weight="bold" text-anchor="middle">${imageCode}</text>
      <text x="50%" y="58%" fill="#94a3b8" font-family="sans-serif" font-size="18" text-anchor="middle">Nahraj soubor images/${imageCode}.png</text>
    </svg>`
  )}`;
  container.innerHTML = `<img src="images/${imageCode}.png" onerror="this.onerror=null;this.src='${placeholderSvg}'" alt="${imageCode}" />`;
}