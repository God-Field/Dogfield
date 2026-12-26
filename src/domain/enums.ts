export class Category {
  /** A category added by a mod follows the rules of its `base`. */
  constructor(public key: string, public index: number, public name: string, public base: Category | null = null) {}
  toString() {
    return "Category." + this.name;
  }
}
export class ItemElement {
  /** Only elements added by mods set the last three; see `ModElement`. */
  constructor(
    public key: string, public index: number, public name: string,
    public color: string | null = null,
    public defendedBy: readonly string[] | null = null, public defends: readonly string[] = [],
  ) {}
  toString() {
    return "ItemElement." + this.name;
  }
}
export class Curse {
  constructor(
    public key: string, public index: number, public name: string,
    public color: string | null = null, public mild = false,
  ) {}
  toString() {
    return "Curse." + this.name;
  }
}
export class Guardian {
  constructor(public key: string, public index: number, public name: string, public color: string | null = null) {}
  toString() {
    return "Guardian." + this.name;
  }
}
export class Team {
  constructor(public key: number, public index: number, public name: string) {}
  toString() {
    return "Team." + this.name;
  }
}
export class GameMode {
  /** `rated` and `waitSeconds` apply to modes that match players from a queue. */
  constructor(
    public key: string, public index: number, public name: string,
    public rated = true, public waitSeconds: number | null = null,
  ) {}
  /** Matches players from a queue, like Royal Duel. */
  get isQueue(): boolean {
    return this.index === 2;
  }
  toString() {
    return "Mode." + this.name;
  }
}

const languageCodes: ReadonlyMap<number, string> = new Map([
  [0, 'us'],
  [1, 'es'],
  [2, 'fr'],
  [3, 'jp'],
  [4, 'kr'],
  [5, 'br'],
  [6, 'ru'],
  [7, 'cn'],
  [8, 'tw'],
  [9, 'tr'],
]);

export class Language {
  constructor(public key: string, public index: number, public name: string) {}
  toString() {
    return "Lang." + this.name;
  }
  getLanguageCode(): string | null {
    return languageCodes.get(this.index) ?? null;
  }
}
export const CategoryArmor = new Category("armor", 2, "armor");
export const CategoryDevils = new Category("devils", 5, "devils");
export const CategoryGuardians = new Category("guardians", 6, "guardians");
export const CategoryMiracles = new Category("miracles", 4, "miracles");
export const CategoryPhenomena = new Category("phenomena", 7, "phenomena");
export const CategorySundries = new Category("sundries", 3, "sundries");
export const CategoryTrade = new Category("trade", 0, "trade");
export const CategoryWeapons = new Category("weapons", 1, "weapons");
export const CurseCold = new Curse("cold", 0, "cold");
export const CurseDarkcloud = new Curse("darkcloud", 7, "darkcloud");
export const CurseDream = new Curse("dream", 6, "dream");
export const CurseFever = new Curse("fever", 1, "fever");
export const CurseFlash = new Curse("flash", 5, "flash");
export const CurseFog = new Curse("fog", 4, "fog");
export const CurseHeaven = new Curse("heaven", 3, "heaven");
export const CurseHell = new Curse("hell", 2, "hell");
export const GuardianEarth = new Guardian("earth", 8, "earth");
export const GuardianJupiter = new Guardian("jupiter", 2, "jupiter");
export const GuardianMars = new Guardian("mars", 0, "mars");
export const GuardianMercury = new Guardian("mercury", 1, "mercury");
export const GuardianMoon = new Guardian("moon", 9, "moon");
export const GuardianNeptune = new Guardian("neptune", 6, "neptune");
export const GuardianPluto = new Guardian("pluto", 5, "pluto");
export const GuardianSaturn = new Guardian("saturn", 3, "saturn");
export const GuardianUranus = new Guardian("uranus", 4, "uranus");
export const GuardianVenus = new Guardian("venus", 7, "venus");
export const ItemElementDarkness = new ItemElement("darkness", 5, "darkness");
export const ItemElementFire = new ItemElement("fire", 0, "fire");
export const ItemElementLight = new ItemElement("light", 4, "light");
export const ItemElementStone = new ItemElement("stone", 3, "stone");
export const ItemElementWater = new ItemElement("water", 1, "water");
export const ItemElementWood = new ItemElement("wood", 2, "wood");
export const LanguageEn = new Language("en", 0, "en");
export const LanguageEs = new Language("es", 1, "es");
export const LanguageFr = new Language("fr", 2, "fr");
export const LanguageJa = new Language("ja", 3, "ja");
export const LanguageKo = new Language("ko", 4, "ko");
export const LanguagePt = new Language("pt", 5, "pt");
export const LanguageRu = new Language("ru", 6, "ru");
export const LanguageZhHans = new Language("zh-hans", 7, "zhHans");
export const LanguageZhHant = new Language("zh-hant", 8, "zhHant");
export const LanguageTr = new Language("tr", 9, "tr");
export const GameModeTraining = new GameMode("training", 0, "training");
export const GameModePrivate = new GameMode("private", 1, "private");
export const GameModeDuel = new GameMode("duel", 2, "duel");
export const TeamSolo = new Team(0, 0, "solo");
export const TeamTeam1 = new Team(1, 1, "team1");
export const TeamTeam2 = new Team(2, 2, "team2");
export const TeamTeam3 = new Team(3, 3, "team3");
export const TeamTeam4 = new Team(4, 4, "team4");
/** Only rooms whose rules raise `maxTeams` have these. */
const addedTeams = [5, 6, 7, 8].map(key => new Team(key, key, `team${key}`));
export const allLanguages = [LanguageEn, LanguageEs, LanguageFr, LanguageJa, LanguageKo, LanguagePt, LanguageRu, LanguageZhHans, LanguageZhHant, LanguageTr];
export const allGuardians = [GuardianMars, GuardianMercury, GuardianJupiter, GuardianSaturn, GuardianUranus, GuardianPluto, GuardianNeptune, GuardianVenus, GuardianEarth, GuardianMoon];
export const allGameModes: GameMode[] = [GameModeTraining, GameModePrivate, GameModeDuel];
export const allCurses = [CurseCold, CurseFever, CurseHell, CurseHeaven, CurseFog, CurseFlash, CurseDream, CurseDarkcloud];
/**
 * Abilities that mods add. A card with one follows the rules of its `base`, an original ability, and a
 * `passive` one works while the card is in the hand, so the card cannot be played.
 */
export const addedAbilities = new Map<string, {base?: string; passive?: boolean}>();
/** Those that mods add have a `base`. */
export const allCategories: Category[] = [CategoryTrade, CategoryWeapons, CategoryArmor, CategorySundries, CategoryMiracles, CategoryDevils, CategoryGuardians, CategoryPhenomena];
export const allTeams = [TeamSolo, TeamTeam1, TeamTeam2, TeamTeam3, TeamTeam4, ...addedTeams];
export const allItemElements = [ItemElementFire, ItemElementWater, ItemElementWood, ItemElementStone, ItemElementLight, ItemElementDarkness];
