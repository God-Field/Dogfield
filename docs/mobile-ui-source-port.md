# God Field 1.5.32 mobile UI port

Dogfield uses a DOM port of the native name-entry and mode-selection screens
for touch-primary browsers and viewports narrower than 600 CSS pixels. The
mobile renderer uses the APK's logo and home/menu backdrops. Each image is
byte-identical to the corresponding asset in the extracted 1.5.32 package.

The measurements below were taken from the installed app and retained 1.5.32
captures at 412 × 732 and 1920 × 1080 logical displays. The font and the sizes
and places of texts no longer follow the app but the website, see
[the client's README](../modern/README.md#differences-from-the-original).

## Name entry

- The native layout switches between portrait and landscape trees with the
  device orientation. Portrait lays out the contain-fit logo, a 100-unit
  spacer, the name form, and a second 100-unit spacer in a column with 20
  units of horizontal padding. Landscape positions the 700-wide logo at
  (190, 60) and centers a fit-height form in a 560 × 300 box.
- The name field and Genesis action share an end-aligned column 600 units
  wide. Portrait uses an 80-unit separator and a 500 × 150 action. Landscape
  uses a 60-unit separator, a 700 × 150 action, and a 20-unit trailing
  spacer. The localized label and action text come from the existing
  translation keys. The field uses 40-unit label text, 50-unit input text,
  a 4-unit olive outline, 20-unit corners, and a pale yellow fill. The
  browser input uses the regular [Material 3 outline padding][padding] and
  a 1.5 line height for the inherited body text metrics.
- The native action plays the click sound and applies an 18-unit name limit,
  counting ASCII once and other UTF-16 units twice. Both browser menu layouts
  share the existing name submission, account, and room-restoration workflow.
  The mobile form uses a browser submit button and supports Enter. The APK's
  version and maintenance checks are outside this menu port.

The prophet and room-password fields use Flutter's
[InputDecorator](https://github.com/flutter/flutter/blob/master/packages/flutter/lib/src/material/input_decorator.dart)
167 ms fast-out-slow-in transition and 0.75 floating scale. The label uses
size 30, so it floats at 22.5. Both fields limit input to 20 characters with
a [TextField character limit](https://github.com/flutter/flutter/blob/master/packages/flutter/lib/src/material/text_field.dart).
The mobile counter and [length formatter](https://github.com/flutter/flutter/blob/master/packages/flutter/lib/src/services/text_formatter.dart)
count grapheme clusters, with a code-point fallback on older browsers without
Intl.Segmenter. The name's submission width rule is separate.

## Mode selection and shell

- The centered mode layouts order Training, Hidden Melee, and Royal Duel.
  The portrait layout has 50-unit gaps and the landscape layout has 15-unit
  gaps. Cards are 600 and 500 units wide in those orientations and 200 units
  tall. The title, user count band, and description use the existing
  localization keys.
- The shell draws the screen backdrop with cover fit. The home layout sizes
  the backdrop to the available height minus the 56-pixel header, and the
  portrait footer covers the bottom 56 pixels of that artwork. The shell uses
  a 660-unit fit width and the 1080 × 660 contain-fit layout rules.
- The Android app switches its Battle layout when the shortest side reaches
  600 logical pixels. At 648 pixels tall it snaps from filling a 599-pixel
  viewport to a centered 324-pixel column at 600 pixels wide. Dogfield
  intentionally fills the portrait viewport on phones and tablets. Home
  and mode selection also fit their controls between the bars on short
  screens. The browser test covers resizing an active Battle across tablet
  and phone sizes.
- Back, Bible, and Settings use the recovered icons and the existing web
  navigation. Training, Hidden Melee, and Royal Duel share the desktop
  actions and user-count subscription. Destination screens and dialogs open
  in the existing web canvas fitted to the mobile viewport.

## Field and card details

- The native card stacks the mode title, user count, and description from
  the top, 5 units down, with the count band inset 10 units on each side.
- Native text fields keep one outline weight while focused, notch it behind
  the floating label, and use Material 3's 0.5-unit tracking. The password
  sheet anchors its action 50 units above the bottom.
- The Royal Duel game count uses 48-unit text. In portrait, Ranking fills
  the footer width and is 56 pixels tall, with a centered icon and label.
  The icon is 50 pixels. The landscape button stays centered at 230 × 40
  pixels.
- Ranking rows are 30 logical pixels tall, 3 apart, with 70-pixel rank and
  80-pixel score columns, 25-pixel rank and score text, and a 30-point name
  fitted to 26 pixels.

## Browser comparison

Before this port, `mobile-ui-new` rendered a 1080-pixel desktop canvas in a
412-pixel viewport. It clipped the name field and included desktop store
links. The mobile tree fits the viewport without horizontal scrolling.

Compared at 412 × 732 CSS pixels with the retained 1080 × 1920 patched
1.5.32 Android captures, normalized to the same viewport:

| Element | Android bounds, rounded | Browser bounds, rounded |
| --- | --- | --- |
| Name field | x 19, y 323, 375 × 67 | x 19, y 323, 375 × 67 |
| Genesis action | x 50, y 440, 312 × 94 | x 50, y 440, 312 × 94 |
| First mode card | x 19, y 148, 375 × 125 | x 19, y 148, 375 × 125 |

The retained captures are `.local-apk/reference-1.5.32/home-patched.png`
and `.local-apk/reference-1.5.32/current.png`. The patched APK draws its
Server URL control over the right side of the home footer. Dogfield uses
the original settings action there. Typeface rasterization depends on the
browser and device. Landscape now has retained native captures from a
1920 × 1080 logical display, with the comparison recorded below.

[padding]: https://api.flutter.dev/flutter/material/InputDecoration/contentPadding.html

## Bible and Settings

- The Bible index uses ten categories, 80-unit buttons, and 30-unit section
  spacers. In portrait, the selected category replaces the list. Its heading
  returns to the list and the shell's Back button closes Bible. The portrait
  category heading and selected item or guardian details stay above the
  scroll viewport. The catalog places a 135-unit details region above the
  expanding scroller, and the guardian tree adds a second details region in
  portrait. The grouping wraps at six portrait or nine landscape tiles, uses
  four-unit gutters, and inserts 30-unit portrait or 15-unit landscape gaps
  at category breaks. The category notes sit after their grids, including
  the Earth and Moon rows and the Fog note. Element rows and notes keep
  fixed heights, shrinking long translations to fit.
- The Settings screen places the volume and language actions before the
  version, store link, credits, and account actions. Native captures in
  `.local-apk/reference-1.5.32/extended/settings-*-portrait.png` show
  280 × 60 controls and a 300 × 100 version card at 412 × 732. The browser
  uses device pixels for those controls and game units for the language and
  deletion dialogs. The language buttons are 400 × 80. Landscape splits the
  ten choices into two columns of five. Choosing a language keeps Settings
  open; the browser reloads into Settings and saves the choice.
- The volume row places a 50-unit icon next to a themed Material slider. The
  icon changes at zero and above 50, and muting uses the zero step. There is
  no independent speaker button. The slider stores a 0–100 range, ten
  divisions, an integer label, and a change handler that divides by 100 and
  saves the volume. There is no release click handler. The label uses size 25.
- The round thumb and 4-unit track in `extended/settings-portrait.png` match
  Flutter's [Material 3 2023 slider](https://github.com/flutter/flutter/blob/master/packages/flutter/lib/src/material/slider.dart).
  Its 144-unit track and [24-unit overlay radius](https://github.com/flutter/flutter/blob/master/packages/flutter/lib/src/material/slider_value_indicator_shape.dart)
  yield a 192 × 48 control. The painted tick centers span 140 units. The
  discrete thumb moves over 75 ms. The halo and numeric
  [drop indicator](https://github.com/flutter/flutter/blob/master/packages/flutter/lib/src/material/slider_parts.dart)
  animate over 100 ms, and the indicator stays up for at least 500 ms from
  interaction start. These pressed-state details come from the framework and
  theme, without a native capture of a held slider. The browser handles
  vertical scrolling and the client handles horizontal adjustment. Keyboard
  and accessibility changes use the range input.
- Settings uses Dogfield's saved audio, language and account actions.
  Dogfield omits the Flutter package licenses screen.
- Bible screenshots covered the index, all ten categories and item previews
  at 412 × 732 and 1920 × 1080. The browser test covers pinned details while
  scrolling, guardian selection and rates, rotation and the language picker.

## Mode destinations and Battle

- The Hidden Melee password sheet uses the native field and action anchored
  near the bottom of the sheet. The browser shares the existing room password
  and submission state.
- Royal Duel uses orientation-dependent spacers, a 560 × 120 Fight action,
  and a 400 × 240 rating summary. Its footer opens Ranking.
- The Training setup and its two pickers were checked against the installed
  1.5.32 app. The web renderer shares player count, Apocalypse and the start
  action's room payload with the desktop controls. For new Training rooms
  the mobile setup is mounted with the room ID. It shows the saved choices
  immediately and stays inert until the first room snapshot confirms
  membership. Restoring an existing Battle skips this pre-render.
- Portrait Battle starts with the 440-unit board and turn gauge, followed by
  the item grid, the player rows and Performed Miracles. This uses the
  recovered layout and the older branch's artwork and measurements,
  cross-checked against a fresh Android Training battle. Browser coverage
  includes starting Battle and opening Bible from the Battle header.

## Hidden Melee lobby

The portrait lobby uses the Solo and Teams columns beside nine entry slots.
Shuffle Teams follows the entry grid, then Apocalypse and Start Battle.
Oracle, Oracle Log, and the users sheet share the 56-pixel footer. The
original toolbar icons are reused. Oracle Log replaces the lobby body. The
native lobby, users sheet, composer, and log captures are in
`.local-apk/reference-1.5.32/extended/`.

The team picker passes 70 to its icon widget. The private lobby captures
identify team 3 as the diamond and team 4 as the upright square. The web
picker shares the roster icon renderer.

Filled entry slots carry the team icon and a bold name. Team choices that
cannot be joined are dimmed to half brightness, and the joined choice has no
extra ring. Long names fit inside the entry and users-sheet pills, and the
composer shows its audience as a placeholder. Oracle Log anchors its entries
to the bottom with the same sender and message styling as the desktop log.

The portrait lobby hangs 95 units below the header and scrolls when it does
not fit. The users sheet is 240px wide and shrinks uniformly below a 466px
viewport, matching captures at 360, 412, 480, and 1920px widths. The kick and
lock dialogs are 560 × 350 units. Lock is a switch: its dialog stays open,
turning rose with a red control while the room is locked. In landscape the
composer is inset 200px on each side with 32px text, matching captures at
1280 and 1920px widths.

The portrait Hidden Melee Battle viewport reserves 56 pixels for the Oracle
footer. The lobby and Battle share room subscriptions, with Oracle Log and
user controls available during play. The portrait abandon action uses the
separate mobile panel associated with the native `abandon` reference. Its
size and placement were checked against the native Training abandon capture.

Battle item previews use the native detail boxes. Portrait fits the detail
into the 450 × 135 box at (105, 275). Landscape anchors it at (770, 445).
Both render over the command area. The app uses separate press, release, and
select callbacks: a held press shows the detail and releasing ends the
preview. Android screen recordings give the timing: a selectable hand item
opens its detail after about 100 ms, so a quick tap only selects it, while
grayed hand items, submitted cards, and status icons open at once. Dragging
more than 18 px off a selectable item closes the detail and cancels the tap.
The app leaves the detail stuck after dragging off a grayed item; the web
client does not copy that.

## Mobile system Back

The native shell allows a route pop only when Bible is closed and the header
has no back callback. Back closes Bible first, then delegates subsequent
requests to the header. Menu, Duel and Training have their own callbacks.

On supporting browsers a CloseWatcher routes close requests to the same
actions as the mobile arrow. The root screen and desktop leave browser
navigation alone. Chromium tests use Escape to exercise this path, including
Bible over Battle, ranking, pickers and abandonment. Android hardware Back
still needs a device check.

## Touch feedback

The Training count uses a 620 × 120 button. The 160 × 100 options call the
same shared button builder. The Android snapshot references the InkSparkle
shader, a radius multiplier of 2.3, and a 617,000 μs duration. The web ripple
follows Flutter's
[InkSparkle](https://github.com/flutter/flutter/blob/3.29.3/packages/flutter/lib/src/material/ink_sparkle.dart)
radius, center and alpha curves. The moving edge uses a CSS approximation of
the GPU sparkle noise. The 200 ms reversible pressed highlight follows
[InkResponse](https://github.com/flutter/flutter/blob/3.29.3/packages/flutter/lib/src/material/ink_well.dart).
These are framework timings. The exact splash factory for each button has
not been independently confirmed.

The count action is passed directly to the Material button. On an accepted
release [InkWell.handleTap](https://github.com/flutter/flutter/blob/master/packages/flutter/lib/src/material/ink_well.dart#L1146)
confirms the splash, deactivates the highlight and calls the action in the
same call stack. The count action plays the click sound and changes picker
state. It never awaits the animation. The browser test holds the ripple
paused while opening the picker to verify this.

The Android embedding reads its scaled touch slop. The recognizer compares
distance strictly against the threshold both before and after acceptance,
and the native getters read the device setting first with a fallback of 18.
Browsers cannot query that setting, so Dogfield uses the
[Android default](https://github.com/aosp-mirror/platform_frameworks_base/blob/master/core/res/res/values/config.xml#L2629)
of 8 CSS pixels regardless of stage scale. Device overrides may differ.

A move beyond that radius cancels activation even if the pointer returns.
Inside a scrollable container, ink starts on an accepted release or after
the [100 ms press deadline](https://github.com/flutter/flutter/blob/master/packages/flutter/lib/src/gestures/constants.dart#L12),
whichever comes first. Earlier swipes paint nothing. Once visible, the
highlight reverses from its current opacity on cancellation or release.
The 617 ms splash runs independently and stays hidden under open dialogs.

The backdrop sets black to 70% opacity. Comparing the side margins in the
retained Training setup and both picker captures gives a median remaining
brightness of 30%. The pickers play the click sound before closing. An
outside tap dismisses the picker, while a cancelled drag or a press starting
inside the panel does not.

## Native landscape verification

Changing the reference device's logical display to 1920 × 1080 exposes the
actual landscape layouts. Captures retained as `extended/menu-landscape.png`,
`extended/abandon-landscape.png`, and a fresh Training defense capture show a
56-pixel header and footer around the 1080 × 660 contain-fit stage. Landscape
navigation uses labeled Bible and Settings buttons and the wide Back action.
The 1.5.32 header sets the route title to 35 with 10 units on either side,
the landscape Back icon is 40, and the labeled action uses a 250 × 56 slot
with 10 × 8 insets, a leading 10-unit gap, a 40-unit icon slot, a fitted
32-unit label and a 20-unit end gap. Portrait retains icon navigation.

The Battle viewport changes its layout on orientation and layout breakpoint
changes. It waits for queued turn animations to settle, renders the latest
room snapshot, and restores selected slots, the selected player, pending
Exchange values, the turn countdown, and the active roster view. The Battle
header remains available when the portrait roster scrolls. The landscape
abandon panel fits its 560 × 300 surface into the body independently of the
Battle stage scale. The confirmation stays centered in the visible body on
rotation. Browser coverage checks the navigation bounds and the abandon
action's 500 × 150 landscape bounds, then rotates the open dialog. Desktop
screens keep their 1080 × 720 canvas and scale it to fit smaller windows.
Browser coverage crosses the compact breakpoint in both directions while
Training and the abandon confirmation stay open.

## Landscape name entry and room footer

At 1920 × 1080 the native name-entry layout keeps its natural size while the
mode menu and rooms scale up to fill the stage. Smaller landscape screens
shrink it. Training uses the same 200 × 90 Apocalypse control as Hidden
Melee. The landscape footer only shows the prophet name when the available
width minus 770 is at least 280. Its 280 × 56 box follows a 10-unit spacer
and uses centered 32-unit text with scaleDown. Browser checks cover 1049 and
1050 logical pixels, plus the Hidden Melee and Battle footers. The web
toolbar fits the three actions into narrower screens to keep all of them
reachable.

## Landscape Hidden Melee and Bible

Hidden Melee uses the recovered team columns and separate 200 × 75 landscape
team controls, switching to 120 × 100 in portrait. The title uses 40-unit
landscape and 30-unit portrait labels. The landscape lobby places Apocalypse
beside the entry list and keeps Shuffle Teams and Start Battle below it. Its
retained reference is `extended/private-lobby-landscape.png`.

Landscape Bible retains the category sidebar alongside its content and keeps
the room footer available. Its stack positions a 220-unit sidebar and an
820 × 630 content area. The Elements layout selects 25-unit text, an
800-unit table, and a 336-unit table height for landscape. Curses uses a
two-column composition. The Guardians preview has a 520-unit left anchor.
Its first column opens guardian details, while the adjacent artifact cells
open artifact details. The item rates panel draws a separate rate label and
value beside the item card. Native captures for Elements, Curses, Trade,
Miracles, Guardians and the guardian preview are retained under
`extended/bible-*-landscape.png`. Browser coverage selects all ten categories
in landscape and returns to the active room.

Bible card text keeps its 0.25px tracking while it is fitted, so French item
names and ability lines stay on one line as in the app. Descriptions with
explicit breaks are sized by their longest line. The French counter-attack
ability prints `{dégâts}` literally in the app too. Mobile Battle uses the
same card type: 24-unit names and values, 18-unit abilities, 20-unit prices.
Its abandon dialog follows the native layout, and the label may grow to 80
units inside 20-unit side padding. The attack and defense previews draw their
element icon at 30 units.

The landscape Duel ranking is a 660px device-pixel panel over the page.
Fight stays visible and usable on both sides of it, as in the app; the
portrait ranking replaces the page. The panel scrolls independently of the
Duel page. Missing record fields fall back to an empty name and a zero rating
offset, so they preserve row positions and tied ranks. Browser tests rotate a
44-row list with missing fields and a long name.

## Royal Duel waiting and Oracle composer

The Royal Duel waiting screen uses a fixed 660 × 300 pink surface with a
centered 120 × 120 Material circular progress indicator and a 10-unit
stroke. Both dimensions and the landscape clipping were checked against the
native waiting capture. The browser uses the Material head/tail and rotation
periods from Flutter's circular indicator implementation.
[Flutter's indicator source](https://github.com/flutter/flutter/blob/3.29.3/packages/flutter/lib/src/material/progress_indicator.dart)
records those animation curves. Ranking uses the native panel's 660-pixel
maximum. Its rows fit narrower browser viewports so the rank and score stay
visible. Back and the waiting timeout both leave the pending room before
returning to Fight. The landscape menu uses bottom alignment and 50-unit
spacers.

The Oracle composer uses the recovered close and send icons. Team chat uses
the suffix control and the audience toggle. The browser shares the existing
team subscription and room-message payload. Three-player coverage checks
delivery of public messages to the other team and keeps team messages within
the sender's team. In the lobby and Battle, floating messages start at the top
edge of the bottom bar and travel to 100 units above the play area over
12 seconds. Portrait uses a 660-unit width. Landscape uses the available
width directly. Only the composer moves up with the keyboard. The browser
test checks the path of a message received while typing and after rotation.

## Battle results and status rows

The result controls use 500 × 90 surfaces at (80, 330) with the native rating
widget. Portrait Victory uses the upper banner and winner badge, while Draw
uses a 155-unit anchor. The renderer orders living players before Performed
Miracles and places defeated players after that control. Rating and miracle
rows keep the portrait 60-unit row height. The HP, MP and currency counters
follow the native right offsets and use 22-unit text in a 28 × 24 box. The
24-unit stat row sits above the curse strip, with the same 1.5× scale applied
to both in portrait. On a 412 × 732 viewport, the fixture's stat glyphs ended
at y535 in Android and Chromium. The curse artwork began at y540.

Fresh captures in `extended/battle-{victory,rating,miracles,draw,reset}-portrait.png`
were made with local finished-match fixtures. These fixtures provide the
end-state snapshots to the native client and browser through the normal room
entry and subscription path. They establish rendering comparisons rather
than a played-match outcome. The native owner also used Finish Battle to
return to Training setup. Browser coverage delivers target, damage, death
and end-game events to a live Duel, checks rating-row dimensions and
defeated-row placement, toggles Performed Miracles, and exits the result view.

The landscape layout positions the board at (10, 0); portrait places it at
the origin. The board is 660 × 420, with Rating at (80, 330). The reset action
uses that same offset, so both buttons start at (90, 330) in landscape. The
winner list uses 40-unit badges separated by 10 units. The browser test
rotates a finished Duel. Landscape results lack a native capture.

The small curse image helper takes height before width, unlike the guardian
helper. Flash measures 74 × 39 pixels in the 1080-wide Victory and Draw
captures, consistent with a 45 × 24 portrait box. Browser coverage checks six
stat spans above the strip and ensures the icons stay inside their row in
both orientations.

## Battle timer

The native timer compares the active callback after both delays. Dogfield
checks the gauge identity before the alarm and again before leaving,
including when a layout change removes a finished gauge before its promise
continuation runs.

## Battle command warnings

The native Pray failure uses the `pray` alert key. Discard, Sacrifice, Sell
and insufficient MP use the same alert surface. The command layer starts at
y10 inside the board and places the alert at (5, 160), giving (5, 170) in
portrait and (15, 170) in landscape.

The alert uses a 650 × 70 box with radius 10, 10-unit horizontal insets, and
bold 60-unit text fitted to the available width. It ignores pointer input.
Each alert replaces the current one and waits 1.5 seconds, clearing only its
own element if it is still current. Browser coverage exercises Pray with a
weapon in both orientations and repeats the tap in portrait.

## Battle command controls

The retained 412 × 732 portrait Exchange capture places the two 120 × 80
stepper columns at game-unit x positions 390 and 520. Their rows start at y
positions 10, 95, 235 and 320 relative to the Battle body. A browser fixture
gives the active Training player the same Exchange item and tests touch
preview, the portrait bounds, and the submitted MP total after rotating to
landscape and back. The active command area and gauge use the portrait and
landscape measurements from the retained Battle captures. The native board
anchors the ATK and DEF/Forgive panels at game-unit y=360 within a
420-unit-high surface, and the landscape layout positions the board 10 units
from the stage edge.

## Battle cards, Dazzled and combat messages

The 1.5.32 board uses x10 and x350 for its 300-unit columns. The large
guardian starts at (10, 55), and the Dazzled panel starts at y160. The latter
uses 10-unit horizontal padding and a centered contain fit for bold 70-unit
text. The two item stacks also use x10 and x350. Beyond three cards, the
vertical offset is 200 × index / (count − 1) with floating-point division.

The effects layer uses the same columns for transfers and guardians, and x20
and x360 for 280-unit messages. The web effects retain their 680-unit
coordinate system, centered on the 660-unit portrait board.

Successful prayer calls the shared combat message. The native callback waits
1,250 ms before removal. The tween uses the first 20% for ease-out motion.
The 280 × 150 combat message centers an 80-unit bold label inside 10 units
of horizontal padding. The centered child gets loose constraints, so short
labels stay at their natural size. Safe
and Poor also reserve 8 units on each side for the border, leaving 244
units for text.

The effects area starts 55 units below the top of the board. Hit, Miss and
Dark Cloud slide into place over a quarter of a second and stay visible
for another three quarters. Confusion bounces twice in one second, ending
10 units higher than it started. Ascension ends when the panel leaves
the field after 2.5 seconds.

Redraw opens from a horizontal line 150 units below the top of the effects
area, or 205 units below the top of the board.
The panel stays in place as the reveal accelerates toward both edges over
one second. It stays fully visible for another second. The 280 × 200 panel
has a 10-unit orange border. The bold label starts at 80 units and shrinks
to fit the 240 units available between the side margins.

## Battle hand and opening

The native hand layout chooses a six-column portrait grid with 100 × 131.25
slots and 8-unit gaps. Landscape uses nine columns of 80 × 105 slots with
3-unit horizontal and 2-unit vertical gaps. The 80 × 80 artwork and disabled
layer scale together. The value strip starts at y=79, with height 26 and
25-unit type in the base 80-unit tile, centered with 2-unit horizontal
padding. The browser fits long values at a fractional font size and aligns
the text baseline with the Android capture. The Discard or Sacrifice control
is positioned separately at (551, 310) in portrait and (674, 363) in
landscape. The portrait grid grows from two rows to three as the hand
expands. The compact layout moves the performed-miracle positions up by six
slots and selects the two- or three-row height. Training captures at nine,
13, and 18 items verified both branches.

The opening uses a 640 × 200 banner with 25-unit corners and fitted 60-unit
text. Empty slots use two 80 × 40 panels; portrait fits these panels to
100 × 50 each without changing grid positions when artifacts arrive. The
Battle header counter keeps the native 140/180 × 36 logical-pixel bounds,
18-pixel corners, and 28-pixel type.

The portrait column places the 440-unit Battle board above a separate
vertical scroll region for the hand and roster. The column reserves a full
row stride for each hand row, then adds a 20-unit gap before the roster.
Roster rows start at the top of their region, with Performed Miracles 5 units
after the living rows. The 250 × 40 button uses a 3-unit stroke, 10-unit
corners, and a 32-unit icon.

The Battle badge uses a 280 × 40 surface with a stroked team icon and fitted
name. The visible and fog-hidden roster surfaces share the left semicircle.
Fog covers the same viewport region as the room background. Verified against
the Android fog fixture at 412 × 732 and at 412 × 581 before and after
scrolling.

The Android emulator comparison covered the opening, portrait and landscape
defense turns, held and released previews, and the large portrait shell
threshold. Browser coverage also checks both hand layouts, the empty panel
sizes, the centered Solo icons, and visible ATK/DEF values alongside the
disabled-art bounds.
