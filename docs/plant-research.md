# Plant & Site Research Notes

Researched 2026-11-11 for the Fully Grown. Machine-readable values live in `src/data/species.json` and `src/data/site.json`; this file explains them. Values marked as *estimates* in the JSON had no direct published number and were set by judgment from the cited sources. Review them before relying on the optimizer.

## Site climate (home, kept private)

| Item | Value | Source |
|---|---|---|
| Coordinates | Not stored in the repository | Kept in git-ignored `scripts/site.config.json` and `src/data/site.local.json` |
| Sunset zone | **24** (marine-influenced) | SANDAG Sunset Zones layer, point query |
| USDA zone | **10b** (35-40 F) | phzmapi.org ZIP lookup; matches computed avg annual extreme min 36.1 F |
| Chill hours (below 45 F, Nov-Feb) | **~154 avg**, range 73-314 | Open-Meteo hourly reanalysis, 10 winters (2015-16 to 2024-25) |
| Chill hours (32-45 F model) | ~158 avg | same |
| Chill portions (Utah model) | ~327 units avg | same |
| Avg Dec-Feb daily low | 47.2 F | same |
| Lowest hourly temp in record | 33.4 F (2024-01-08) | same |
| Frost days/yr | ~0 | same |

**Caveat:** the weather grid point is about 4 km NE of the house (88 m elevation) and reanalysis smooths extremes. On clear, still nights, low spots in your yard can be several degrees colder, so occasional light frost is still possible. The elevation-based cold-pocket scoring (Phase 4) exists for this.

Chill hours swing about 4x between winters. Warnings should show both the average and the range.

## What this means for your plant list

- **Flora Gold apricot is the main concern.** Dave Wilson lists "400 or fewer" chill hours, and you average about 154 (best recent winter 314). Expect light or irregular crops. It is still one of the lower-chill apricots, so it's a reasonable gamble, but the app will flag it.
- **Black mulberry depends on the cultivar.** Black Beauty-type needs 200 hours or less (roughly OK), while Persian needs 400-600 (poor fit). The JSON assumes about 200. **Tell me which cultivar you're buying.**
- **The fig is fine.** Figs need about 100 chill hours.
- **The avocados are a good pair.** Reed is type A and Fuerte is type B, so they're complementary. Both are frost-tender (Reed about 30 F, Fuerte about 27 F); your site rarely gets there, but use the warm spots for them.
- **Cheena** is actually a **jackfruit x chempedak hybrid** ("jack-edak"). It's smaller (10-20 ft) and more cold-tolerant (about 30 F briefly) than regular jackfruit, so it's a better fit for your site. No San Diego harvest timing was found; the Jul-Oct window is a guess.
- **Citrus:** sizes assume semi-dwarf rootstock (10-15 ft), which is what most nurseries sell. If yours are standard rootstock, sizes roughly double.
- **Grapes:** chill needs depend on the variety. Choose low-chill table varieties. Default vine spacing is 6 ft (UC recommends 4-8 ft).

## Sources

**Avocado:** most of the avocado values were cross-checked across these sources:
- [UC Master Gardeners - Avocado varieties](https://www.ucanr.edu/node/129809)
- [Greg Alder - Reed profile](https://gregalder.com/yardposts/the-reed-avocado-tree-a-profile/)
- [Four Winds - Reed](https://www.fourwindsgrowers.com/products/reed-avocado-tree)
- [Four Winds - Fuerte](https://www.fourwindsgrowers.com/products/fuerte-avocado-tree)

**Jackfruit:**
- [Top Tropicals - Cheena tree](https://toptropicals.com/store/item/4692.htm)
- [Top Tropicals - Cheena article](https://toptropicals.com/html/toptropicals/articles/fruit/cheena.htm)

**Mulberry:**
- [Growables - Black Mulberry](https://growables.com/information/TropicalFruit/Mulberry.htm)
- [Dave Wilson - Fruiting mulberries](https://www.wheretobuy.davewilson.com/product-information/product/fruiting-mulberries)

**Apricot:**
- [Dave Wilson - Flora Gold](https://www.davewilson.com/nurseries/products/fruit-trees/apricot/flora_gold/)
- [Roger's Gardens - Gold Kist (size proxy)](https://www.rogersgardens.com/products/11111288011)

**Citrus:**
- [Four Winds - Cara Cara](https://www.fourwindsgrowers.com/products/cara-cara-sweet-orange)
- [UC ANR - Cara Cara](https://ucanr.edu/node/108455)
- [Four Winds - Santa Teresa](https://www.fourwindsgrowers.com/products/santa-teresa-feminillo-lemon-one-year-old-tree)
- [UCR Citrus Variety Collection - Femminello](https://citrusvariety.ucr.edu/citrus/femminello.html)

**Fig:**
- [One Green World - White Madeira](https://onegreenworld.com/product/white-madeira-fig/)
- [UC ANR Home Orchard - Fig](https://homeorchard.ucanr.edu/Fruits_&_Nuts/Fig/)
- [Dave Wilson - Figs](https://www.wheretobuy.davewilson.com/product-information/product/figs)

**Grape:**
- [UC IPM - Growing grape](https://ipm.ucanr.edu/home-and-landscape/cultural-tips-for-growing-grape/)
- [UC Master Gardeners - Grapes](https://ucanr.edu/node/152240)

## Not found / estimated
- **Avocado A/B partner distance:** no source gives a number. The default is 50 ft (15.2 m), and it is editable. UC notes bees and wind usually suffice in home gardens.
- **Minimum maintainable sizes:** these are judgment calls, based on "can be pruned smaller" statements in the sources. Greg Alder keeps Reed at about 10 ft wide.
- **Shade densities and leaf-off months:** estimates.
- **Water need categories:** estimates relative to each other: avocado and jackfruit high; citrus, apricot and mulberry medium; fig and grape low.
