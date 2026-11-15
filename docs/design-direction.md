# GridWise design direction: control-room daylight

This document records the design audit of GridWise as it stood before this redesign, the references it drew on, and the identity that replaced it.

## 1. Audit of the previous design (rendered at 1440 px and 390 px)

| Category | Score | Why |
| --- | --- | --- |
| Visual identity and originality | 4 / 10 | Near-black canvas with one acid-green accent, mono uppercase eyebrows, pills and glows: the most common look of generated dashboards. The isometric campus was the only distinctive element. |
| Professionalism | 6 / 10 | Clean spacing and consistent components, but the chrome (status chips, badges, pills) competes with the content. |
| UX clarity and simplicity | 4 / 10 | Every page opens with the same pill, title, description and a control card full of metadata. On a phone, the Command Center's whole first screen is solver status. |
| Information hierarchy | 4 / 10 | The answers (peak −24.6 %, bill −3.0 %, critical load protected) sit below status chips, legends and controls. Everything has the same visual weight. |
| Visual storytelling | 6 / 10 | The landing day story and the outage sequence tell a story; the workspaces do not. |
| Data visualization quality | 6 / 10 | The custom dispatch board, Sankey and outage strip are honest and dense. Chart titles name the chart type ("Energy performance") instead of the finding, and several charts repeat each other. |
| Animation and interaction | 6 / 10 | Flow animation and the scroll camera are purposeful; badges and cards have no feedback language of their own. |
| Mobile responsiveness | 5 / 10 | Nothing overflows, but the pages are very long and lead with metadata. |
| Accessibility | 8 / 10 | axe-clean, labelled controls and tables behind every chart. |
| Overall hackathon presentation | 5.5 / 10 | Credible engine, generic skin. |

What made it read as generated: the dark-plus-neon palette, `MONO · UPPERCASE · DOT-JOINED` labels, a pill on every page header, identical rounded cards, delta pills under every number, and "Assumption" badges on tiles.

What was removed:
- The per-page "Simulated scenarios" pill. The honesty statement now appears once, in the shell.
- The duplicated backend status indicators.
- The Command Center's four-mode energy chart, which repeated the dispatch board.
- The Command Center's workspace link cards, which repeated the navigation.
- Mono uppercase eyebrows.
- Glows on buttons.

What was retained: the optimizer, every number and its provenance, the isometric campus (now framed as a viewport), the dispatch board, the outage sequence, the Sankey, the evidence-linked Copilot, and the accessibility work.

## 2. References and the principles taken from them

- **High-performance HMI (ISA-101):** a neutral grey canvas, colour reserved for meaning and abnormal states, analog indicators next to numbers, and situation awareness first. GridWise is an operator tool for an energy system, so its own industry's display standard is the most relevant reference.
- **Financial Times visual journalism (Alan Smith, John Burn-Murdoch):** narrative chart titles that state the finding, with annotation placed near the data.
- **Electricity Maps and GridStatus:** one clear object (the map or the grid) with a time control, calm data-first layouts, and sources named.
- **Engineering software with a dark viewport inside a light application:** the site is shown through a window, and the instruments sit around it.

## 3. Identity

**Concept.** A daylight control room. The application is a light, neutral instrument panel. The only dark surface is the viewport onto the simulated campus, so the eye goes there first. Colour means energy (one colour per carrier) or state (green better, amber constrained, red failed); everything else is greyscale.

**Colour.**
- Canvas `#E4E7EA` (neutral grey)
- Plate `#F3F4F5` (raised instrument plate)
- Ink `#14181D`
- Ink 2 `#454E59`
- Ink 3 `#5A6370`
- Rule `#C5CBD1`
- Viewport `#0B1220`

**Energy and state colours.** One meaning per colour:
- Grid `#1F5FBF`
- Solar `#B7791F`
- Battery `#6D4BC3`
- EV `#0F7C86`
- Critical load: ink
- Flexible load `#8C96A2`
- Better `#1D7A4C`
- Constrained `#A66300`
- Failure `#C62D24`

**Type.** Barlow throughout, with Barlow Semi Condensed for headlines and large numerals. Barlow's grotesque roots in road and infrastructure signage suit labelled equipment. There are no monospace labels; figures use tabular numerals.

**Layout.**
- A flat left rail for navigation.
- Each workspace opens with a situation sentence: the finding, in words, with its numbers.
- Analog indicators sit beside every headline number.
- Plates have a 4 px radius and a 1 px rule, with no shadows and no gradients.

**Motion.**
- Motion only shows a change of state: equipment fading between hours, the camera moving onto a selected asset, bars gliding between schedules, and one scroll story on the landing page.
- No entrance animations on sections.
- Reduced motion stops all of it.

## 4. What was implemented

- **Tokens:** the theme in `frontend/src/index.css` is now the light instrument panel. A `.viewport` scope switches every token back to its night value inside the campus windows and on the landing page, so components read correctly on both.
- **Type:** Barlow and Barlow Semi Condensed, self-hosted through `@fontsource`. Inter and JetBrains Mono are removed. Mono uppercase labels are gone everywhere, including the campus tags.
- **Shell:** a plate-coloured navigation rail. The active workspace is shown in inverted ink, each destination has a one-line purpose, and the honesty note and backend status appear once. The navigation carries the scenario, schedule and hour into the Command Center, Twin and Resilience Center, which replaces the Command Center's duplicate link cards.
- **Command Center:** opens with the situation in sentences (the scenario, what the plan changes and the trade-off). Then come the headline numbers with analog baseline-against-optimized meters, then the campus, then the dispatch board. The repeated four-mode chart was removed.
- **Digital Twin:** the campus comes first, and the summary tiles follow it.
- **Shared components:** pills became squared status tags, change values became coloured text, assumption badges became dotted-underline markers, and panels have no shadows.
- **Charts:** the custom charts were recoloured for light plates; the campus keeps its night palette.

## 5. Final assessment (same categories)

| Category | Before | After | Notes |
| --- | --- | --- | --- |
| Visual identity and originality | 4 | 7 | A distinctive concept with a reason behind it (an HMI daylight panel around a dark site window). It is not yet a fully bespoke brand. |
| Professionalism | 6 | 7.5 | Calm, consistent and typographically confident. |
| UX clarity and simplicity | 4 | 6.5 | The Command Center now leads with the answer. The Studio's controls and the Analytics page are still long. |
| Information hierarchy | 4 | 7 | The situation sentence and meters come first; status is demoted. |
| Visual storytelling | 6 | 7 | Landing scroll camera, outage sequence, situation sentence. |
| Data visualization quality | 6 | 7.5 | Analog meters, the dispatch board, Sankey, heatmap and ranked curve. Most chart titles still name the chart rather than state the finding. |
| Animation and interaction | 6 | 7 | Motion is tied to state changes; the camera focus and outage playback have a purpose. |
| Mobile responsiveness | 5 | 6 | No overflow at 390 px, but pages remain long and the scenario status card is tall on phones. |
| Accessibility | 8 | 8.5 | axe-clean at desktop, tablet and phone sizes after fixing one contrast issue. Reduced motion is respected. |
| Overall hackathon presentation | 5.5 | 7 | Credible and coherent. The next step would be narrative titles on every chart, a shorter Studio, and an Analytics page cut to its five key questions. |
