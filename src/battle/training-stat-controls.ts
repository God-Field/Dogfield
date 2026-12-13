import {surfaceSize, radius} from '../ui/theme';
import {colors} from '../ui/palette';
import { AnimatedElement } from '../ui/elements';
import { ActionCard } from '../ui/components';
import { TrainingStatDisplay, createTrainingStatDisplay } from '../ui/stat-widgets';
import { Team } from '../domain/enums';
import {isStatTransferEnabled} from '../engine/stats';
import {sounds, playSound} from '../services/audio';

const stepperButtonTops: ReadonlyMap<number, number> = new Map([
  [10, 60],
  [1, 120],
  [-1, 240],
  [-10, 300],
]);

const mobileStepperButtonTops: ReadonlyMap<number, number> = new Map([
  [10, 10],
  [1, 95],
  [-1, 235],
  [-10, 320],
]);

interface TrainingTarget {
  team: Team;
  hp: number;
  mp: number;
  cp: number;
}
export class TrainingStatControls extends AnimatedElement<HTMLDivElement> {
  constructor(public statDisplay: TrainingStatDisplay, public hpMpButtons: StepperButton[], public hpCpButtons: StepperButton[], element: HTMLDivElement) {
    super(element);
  }
  renderTrainingStatControls(mobile: boolean): void {
    this.statDisplay.domElement.style.top = '180px';
    this.domElement.append(this.statDisplay.domElement);
    const renderColumn = (stat: 'mp' | 'cp', buttons: StepperButton[], left: number) => {
      for (const amount of stepperButtonTops.keys()) {
        const button = createStepperButton(amount, mobile);
        button.setElementBounds({left});
        button.domElement.dataset.exchangeStat = stat;
        button.setActionHandler(() => {
          playSound(sounds.increase);
          if (stat === 'mp') this.statDisplay.adjustHpAndMp(amount);
          else this.statDisplay.adjustHpAndCp(amount);
          this.updateTrainingStatButtons();
        });
        this.domElement.append(button.domElement);
        buttons.push(button);
      }
    };
    renderColumn('mp', this.hpMpButtons, mobile ? 190 : 180);
    renderColumn('cp', this.hpCpButtons, 320);
    this.updateTrainingStatButtons();
  }
  restoreExchange(display: TrainingStatDisplay): void {
    this.statDisplay.setValues(display.hp, display.mp, display.cp);
    this.updateTrainingStatButtons();
  }
  updateTrainingStatButtons(): void {
    const {hp, mp, cp} = this.statDisplay;
    for (const button of this.hpMpButtons) button.setDisabled(!isStatTransferEnabled(hp, mp, button.amount));
    for (const button of this.hpCpButtons) button.setDisabled(!isStatTransferEnabled(hp, cp, button.amount));
  }
}
/** The app uses one set of large controls in both orientations. */
export function createTrainingStatControls(target: TrainingTarget, mobile = false, landscape = false): TrainingStatControls {
  const display = createTrainingStatDisplay(target.team, target.hp, target.mp, target.cp, mobile),
    element = document.createElement('div'),
    controls = new TrainingStatControls(display, [], [], element);
  controls.applyElementStyles(element, mobile ? 400 : 350, landscape ? 210 : 200, 0, 440);
  element.className = 'battle-exchange';
  controls.renderTrainingStatControls(mobile);
  return controls;
}
export class StepperButton extends ActionCard {
  constructor(public amount: number, element: HTMLDivElement) {
    super(element);
  }
  renderStepperButton(mobile: boolean): void {
    const top = (mobile ? mobileStepperButtonTops : stepperButtonTops).get(this.amount);
    if (top === undefined) throw new TypeError();
    const height = mobile ? 80 : surfaceSize.stepper.height;
    this.renderCard({
      ...surfaceSize.stepper, height, top, radius: radius.medium,
      background: colors.oliveBright,
      insetBorder: {width: 2, color: colors.amberPale, inset: 4},
      label: {
        text: this.amount > 0 ? `+${this.amount}` : String(this.amount),
        height, left: null, top: null, width: 120,
        size: mobile ? 50 : 35, color: colors.amberPale, bold: true, fit: true
      }
    });
    this.initializeClickable();
  }
}
export function createStepperButton(amount: number, mobile = false): StepperButton {
  const element = document.createElement('div'),
    button = new StepperButton(amount, element);
  button.applyElementStyles(element, mobile ? 80 : 50, null, null, 120);
  button.renderStepperButton(mobile);
  return button;
}
