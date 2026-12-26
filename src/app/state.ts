import type {FirebaseAuth} from '../services/firebase';
import type {Language} from '../domain/enums';
import type {ItemDefinition} from '../domain/models';
import type {Translations} from '../i18n/translations';
import {defaultItemCatalog} from '../domain/item-catalog';
import {defaultRules, type Rules} from '../domain/rules';

class ApplicationState {
  auth!: FirebaseAuth;
  database!: unknown;
  language!: Language;
  translations!: Translations;
  /** Those of the current room, or of a training room outside rooms. */
  rules: Readonly<Rules> = defaultRules;
  get itemModels(): ItemDefinition[] { return defaultItemCatalog.models; }
  get totalGiftRate(): number { return defaultItemCatalog.totalGiftRate; }
  audioElements = new Set<string>();
  isMuted = false;
  volume = 0;
}

export const state = new ApplicationState();
