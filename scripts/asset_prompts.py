"""Prompts of the Dead Ground 2.3 generated art pack (gpt-image-2).

Every subject is original. Sprites, props, icons and effects are requested on a
flat chroma magenta background that `build_art_pack.py` keys out.
"""

CHROMA = "Flat solid pure magenta #FF00FF background filling the whole frame, no magenta or pink on the subject, no text, no letters, no logo, no watermark."

STYLE = (
    "Semi-realistic painterly survival art, muted charcoal and olive palette with matte materials, "
    "crisp readable silhouette, contemporary anonymous European suburb, no gore."
)

SPRITE = (
    "Top-down game sprite viewed from directly above (orthographic, 90 degrees), whole subject centered "
    "with generous empty margin, facing the top of the image, uniform soft ambient light, no cast shadow, "
    "no ground, no scenery. " + STYLE + " " + CHROMA
)

ACTOR_POSE = (
    "Neutral standing pose for animation rigging: head at top center, both arms slightly away from the torso "
    "with hands clearly separated, both legs side by side and shoulder-width apart with feet visible below the body, "
    "body perfectly symmetric along the vertical axis."
)

ACTORS = {
    "player": "An original adult civilian survivor holding a short carbine with both hands, muzzle pointing to the top, "
              "worn olive field jacket, charcoal hood, small backpack, lime-green armband on the left arm.",
    "walker": "An original shambling infected civilian, torn dark burgundy sweater, grey skin, hunched shoulders, "
              "arms reaching slightly forward.",
    "runner": "An original lean fast infected young adult, ripped rust-orange running jacket, wiry limbs, "
              "aggressive forward lean.",
    "brute": "An original massive hulking infected labourer, huge shoulders and arms, torn brown work overalls, "
             "very wide silhouette.",
    "screamer": "An original tall gaunt infected with elongated limbs and a wide open mouth, tattered dark violet coat.",
    "spitter": "An original infected with a swollen glowing olive-green throat sac, stained olive raincoat, hunched neck.",
    "armored": "An original infected wearing improvised scavenged protection: dented riot-style plates made of road signs "
               "and sports pads strapped over clothes, no insignia, heavy and broad.",
    "alpha": "An original towering horde alpha infected, charcoal skin with crimson cracks and faint amber glowing eyes, "
             "spiky bone growths on shoulders, imposing and much larger than a human.",
}

VEHICLE = (
    "An original rugged unmarked civilian expedition van seen exactly from above, front pointing to the top, "
    "amber-grey paint, reinforced bumper bars, roof rack with jerrycans and supply crates, no text or badges. "
)

PROPS = {
    "poi-house": "A small abandoned suburban house seen from directly above: weathered terracotta roof, overgrown little garden, broken fence.",
    "poi-market": "A small looted convenience store seen from directly above: flat roof with ventilation units, scattered carts and boxes at the entrance.",
    "poi-pharmacy": "A small pharmacy building seen from directly above: flat grey roof, a plain green cross panel on the roof, boarded windows.",
    "poi-police": "A small abandoned police post seen from directly above: flat roof with antenna, barricades and sandbags around it, no insignia.",
    "poi-warehouse": "A long industrial warehouse seen from directly above: corrugated metal roof, loading bays, stacked pallets.",
    "poi-fuel": "A small fuel station seen from directly above: canopy roof over two pump islands, abandoned car, oil stains.",
    "poi-clinic": "A small medical clinic seen from directly above: white flat roof with a red cross panel, ambulance bay, triage tents.",
    "poi-hardware": "A hardware store seen from directly above: flat roof, piles of lumber and pipes in the yard, wheelbarrows.",
    "poi-school": "A small evacuated school seen from directly above: L-shaped building, empty courtyard with faded play markings, abandoned bags.",
    "poi-bunker": "A civil defence shelter seen from directly above: concrete hatch and blast door entrance half buried in a grassy mound, vents.",
    "base": "A fortified survivor base compound seen from directly above: circular wooden palisade with metal sheets, small watchtower, tents, "
            "a garden plot, a radio mast with a small lime-green light, crates and a campfire in the middle.",
    "outpost": "A small survivor outpost seen from directly above: sandbag ring, a tarp shelter, supply crates and a small lime-green signal lamp.",
    "nest": "An infected nest seen from directly above: a dark crater of organic dark-crimson fungal growth and tangled roots spreading over rubble, faint red glow, no bodies, no gore.",
    "beacon": "An evacuation radio beacon seen from directly above: tripod mast with dish antenna, battery crates, cables and a bright lime-green signal light.",
    "trap": "An improvised defensive trap seen from directly above: a ring of sharpened stakes and barbed wire around a spring snare, scrap metal.",
    "signal-crate": "A rugged military-style electronic signal module case seen from directly above, open, glowing amber circuitry, no markings.",
}

FX = {
    "fx-muzzle": "A single bright muzzle flash burst seen from above, yellow-white core with orange star-shaped petals, game effect sprite.",
    "fx-smoke": "A single soft round puff of grey smoke seen from above, wispy edges, game effect sprite.",
    "fx-acid": "A single splash of glowing olive-green acid seen from above, irregular droplets, game effect sprite.",
    "fx-spark": "A small burst of bright impact sparks and debris seen from above, warm orange, game effect sprite.",
    "fx-stain": "A dark dried irregular ground stain seen from above, very dark brown-red, subtle, no gore, game decal.",
    "fx-blast": "A single round explosion fireball seen from above, orange and yellow fire with dark smoke ring, game effect sprite.",
}

TEXTURES = {
    "tex-ground": "Seamless tileable texture seen from directly above: dry overgrown urban wasteland ground, patchy olive grass, dirt, small stones and leaves. Even lighting, no objects, no shadows from objects, fills the whole frame edge to edge.",
    "tex-asphalt": "Seamless tileable texture seen from directly above: cracked weathered dark grey asphalt with small weeds in cracks. Even lighting, no markings, fills the whole frame edge to edge.",
    "tex-roof": "Seamless tileable texture seen from directly above: weathered dusty flat concrete rooftop with stains and gravel patches. Even lighting, fills the whole frame edge to edge.",
    "tex-tiles": "Seamless tileable texture seen from directly above: old weathered terracotta roof tiles with moss. Even lighting, fills the whole frame edge to edge.",
    "tex-rubble": "Seamless tileable texture seen from directly above: scattered concrete rubble, broken bricks and dust. Even lighting, fills the whole frame edge to edge.",
}

ICON = (
    "Single game UI icon, one object only, centered, three-quarter view, slight dark outline, painterly semi-realistic, "
    "muted palette with one clear accent colour, readable at 32 pixels, generous empty margin. " + CHROMA
)

ICONS = {
    # resources
    "res-food": "a dented tin can of food with a plain blank label",
    "res-water": "a clear plastic water jerrycan with blue water",
    "res-wood": "a small bundle of split wooden planks tied with rope",
    "res-metal": "a pile of scrap metal plates, bolts and a steel bracket",
    "res-ammo": "a small open box of brass rifle cartridges",
    "res-medicine": "a white first-aid pouch with a plain red cross and pill bottle",
    "res-fuel": "a red metal jerrycan of fuel",
    "res-parts": "a cluster of gears, a spark plug and small mechanical parts",
    "res-intel": "a folded paper map with pins and a small notebook",
    # structures
    "st-wall": "a section of palisade made of sharpened logs reinforced with metal sheets",
    "st-watchtower": "a small wooden watchtower with a ladder",
    "st-workshop": "a workbench with a vice, hammer and wrench",
    "st-infirmary": "a field hospital stretcher bed with a red cross blanket",
    "st-garden": "a raised vegetable garden bed with green sprouts and a water filter barrel",
    "st-generator": "a portable diesel generator with cables and a glowing lime indicator",
    "st-radio": "a long-range radio set with a tall antenna",
    # research
    "rs-ballistics": "a rifle scope next to brass cartridges",
    "rs-triage": "a clipboard with a triage tag and stethoscope",
    "rs-mechanics": "a wrench crossed over a car engine piston",
    "rs-radioNetwork": "three small radio antennas linked by glowing lime signal arcs",
    "rs-fortification": "stacked modular metal barricade panels with bolts",
    "rs-virology": "a test tube rack with glowing green samples and a microscope",
    "rs-logistics": "stacked supply crates on a pallet with a route map",
    "rs-evacuationProtocol": "a signal flare and an evacuation checklist on a clipboard",
    # crafting
    "cr-ammoCrate": "a closed olive ammunition crate with latches",
    "cr-fieldKit": "a compact olive field medical kit with bandages",
    "cr-repairKit": "an open toolkit roll with wrenches and duct tape",
    "cr-trap": "a spring-loaded snare trap with sharpened stakes",
    "cr-antidote": "an auto-injector syringe filled with glowing lime antidote",
    # weather
    "wx-clear": "a pale sun behind a thin haze",
    "wx-rain": "a dark rain cloud with falling rain drops",
    "wx-fog": "layers of grey drifting fog",
    "wx-storm": "a black storm cloud with a bright lightning bolt",
    "wx-heat": "a scorching orange sun with heat shimmer",
    # missions
    "ms-rescue": "a handheld radio with a red distress light",
    "ms-supply": "a supply cache of crates under a tarp",
    "ms-nest": "a dark crimson organic fungal infection growth",
    "ms-intel": "a stack of archived folders and a USB drive",
    "ms-vehicle": "the front of an abandoned amber-grey van",
}

ILLUSTRATION = (
    "Cinematic semi-realistic illustration, contemporary survival in an anonymous European or Mediterranean suburb, "
    "matte materials, charcoal and olive palette with discreet lime-green #c9f46b signal light accents, realistic "
    "proportions, wide composition readable after cropping, no readable text, no logo, no official uniform, no gore, "
    "no identifiable monument, no watermark."
)

ILLUSTRATIONS = {
    "panel-research": ("1536x1024", "A makeshift research lab in a school classroom: whiteboard sketches without text, microscopes, sample fridges, a survivor in a lab coat working at night under green lamp light."),
    "panel-workshop": ("1536x1024", "A survivor workshop inside a garage: workbench with tools, scrap metal, a half-built trap, sparks from a grinder, hanging lamps."),
    "panel-community": ("1536x1024", "A survivor community gathered around a campfire inside a fortified courtyard at dusk: diverse adults sharing food, tents, a guard on the palisade."),
    "panel-base": ("1536x1024", "A fortified civilian base seen in high oblique view in daytime: wooden and metal palisade, watchtower, garden plots, generator, radio mast with a green light."),
    "panel-outposts": ("1536x1024", "A small outpost on the roof of a supermarket at sunrise: sandbags, a tarp, binoculars, a survivor watching an empty street below."),
    "panel-threat": ("1536x1024", "A dark infected nest spreading through an abandoned underground car park: crimson fungal growths, emergency red lights, distant shambling silhouettes, no gore."),
    "loading-briefing": ("1536x1024", "Night briefing around a paper map lit by a lime-green lamp: hands placing pins, radio set, coffee cups, tense atmosphere."),
}

# ---------------------------------------------------------------- lot 2

ICONS_2 = {
    # barre d'actions
    "act-fire": "a short civilian carbine firing with a small muzzle flash",
    "act-melee": "a heavy wrench raised for a strike with motion lines",
    "act-heal": "a roll of bandage and a small med kit with a plain red cross",
    "act-antidote": "an auto-injector syringe with glowing lime liquid",
    "act-sprint": "a worn hiking boot kicking up dust, motion lines",
    "act-auto": "a tripod-mounted sentry rifle with a lime targeting light",
    "act-return": "a small fortified house with a lime-green radio light, home",
    # rôles de survivants
    "role-idle": "a folding camp chair with a coffee mug",
    "role-guard": "a binocular and a whistle on a lanyard",
    "role-medic": "a stethoscope around a white armband with a red cross",
    "role-engineer": "a hard hat over a wrench and screwdriver",
    "role-scout": "a compass on top of a folded trail map",
    "role-farmer": "a trowel and a basket of fresh vegetables",
}

PORTRAIT = (
    "Square head-and-shoulders portrait of an original adult civilian survivor, neutral determined expression, "
    "worn practical clothes, dusty dim light, dark charcoal background with a discreet lime-green rim light. "
    + "Semi-realistic painterly illustration, no text, no logo, no gore."
)

PORTRAITS_2 = {
    "survivor-07": "a woman in her sixties with short grey hair and a knitted scarf",
    "survivor-08": "a young man of South Asian descent with a beanie and a scratched cheek",
    "survivor-09": "a broad-shouldered Black woman in her forties wearing a mechanic jacket",
    "survivor-10": "a wiry man in his fifties with a grey beard and reading glasses",
    "survivor-11": "a young East Asian woman with a ponytail and a hi-vis vest",
    "survivor-12": "a North African man in his thirties with a short beard and a hooded parka",
}

ILLUSTRATIONS_2 = {
    "difficulty-easy": ("1536x1024", "A quiet suburban street at morning with a survivor scouting from a rooftop, few distant infected, calm light."),
    "difficulty-normal": ("1536x1024", "A survivor running between abandoned cars at dusk while a group of infected approaches, tense."),
    "difficulty-hard": ("1536x1024", "A burning barricade at night under heavy rain, a dense horde pressing against it, red emergency lights."),
    "tutorial-1": ("1536x1024", "A survivor standing at the edge of a fallen quarter looking at a paper map, smoke columns on the horizon."),
    "tutorial-2": ("1536x1024", "Two survivors carefully entering a looted pharmacy with flashlights, shelves knocked over."),
    "tutorial-3": ("1536x1024", "Survivors working together in a fortified yard: a guard on a tower, a medic, an engineer fixing a generator, a gardener."),
    "tutorial-4": ("1536x1024", "A radio beacon mast lit with a lime-green signal at dawn while a civilian convoy approaches in the distance."),
}

FOG = "Seamless tileable texture: soft drifting wisps of white fog and mist on a pure black background, no objects, even density, fills the frame edge to edge."

# ---------------------------------------------------------------- lot 3

BESTIARY = (
    "Square bestiary card illustration of an original infected creature, three-quarter view, full upper body, "
    "dim emergency lighting, dark charcoal background with faint red haze. Semi-realistic painterly horror-survival art, "
    "unsettling but no gore, no blood spray, no text, no logo."
)

BESTIARY_2 = {
    "bestiary-walker": "a shambling infected civilian in a torn burgundy sweater, grey skin, slack jaw",
    "bestiary-runner": "a lean fast infected in a ripped rust-orange running jacket, crouched to sprint",
    "bestiary-brute": "a massive hulking infected labourer in torn brown overalls with enormous arms",
    "bestiary-screamer": "a tall gaunt infected in a tattered violet coat, mouth stretched open in a scream",
    "bestiary-spitter": "an infected in a stained olive raincoat with a swollen glowing green throat sac",
    "bestiary-armored": "an infected wearing scavenged plates made of road signs and sports pads, dented helmet",
    "bestiary-alpha": "a towering horde alpha with charcoal skin, crimson cracks, amber eyes and bone spikes on the shoulders",
}

ICONS_3 = {
    "vit-health": "a red heart with a small heartbeat line",
    "vit-stamina": "a lightning-shaped lung with blue energy",
    "vit-infection": "a crimson virus particle with spikes",
    "vit-noise": "a loudspeaker emitting orange sound waves",
    "vit-threat": "a red warning triangle over a claw mark",
    "vit-infected": "a pale infected skull silhouette with red eyes, no gore",
}

# ---------------------------------------------------------------- lot 4

DECOR_4 = {
    "decor-car-wreck": "A rusty abandoned compact car seen from directly above, doors open, flat tyres, cracked windshield, dusty roof.",
    "decor-burnt-car": "A burnt-out car shell seen from directly above, blackened metal, no paint left, scorched interior, broken glass around.",
    "decor-barricade": "A short improvised road barricade seen from directly above: two concrete blocks, a wooden pallet and coils of barbed wire.",
    "decor-debris": "A small pile of street debris seen from directly above: broken bricks, a fallen street sign, torn bags and a tyre.",
    "decor-tent": "An abandoned small camping tent seen from directly above, torn olive fabric, a sleeping bag and cooking pot beside it.",
    "decor-dead-tree": "A leafless dead tree seen from directly above, dark twisted branches spreading out, a few dry leaves on the ground.",
}

ICONS_4 = {
    "cond-bleeding": "a single dark red blood drop with a bandage strip across it",
    "cond-sprain": "an ankle wrapped in an elastic support bandage, orange warning glow",
    "cond-fracture": "a white bone cracked in two with a red jagged line",
    "cond-vehicle": "a rugged olive expedition van seen from the side",
}

# ---------------------------------------------------------------- lot 5

ICONS_5 = {
    "ui-sound-on": "a rugged military field radio speaker emitting soft lime-green sound waves",
    "ui-sound-off": "a rugged military field radio speaker crossed by a short red slash, no waves",
    "ui-pause": "two thick vertical olive metal bars, like a pause symbol stamped on a steel plate",
    "ui-play": "a thick lime-green triangle pointing right, like a play symbol stamped on a steel plate",
    "ui-settings": "a worn steel cog wheel with a small wrench crossing it",
    "ui-search": "a brass magnifying glass over a folded paper map",
    "ui-locate": "a lime-green GPS crosshair target over a tiny map pin",
}

# ---------------------------------------------------------------- lot 6

APP_ICON = (
    "Square mobile app icon artwork, full bleed, no text, no letters: a lone survivor silhouette standing on a rooftop "
    "seen from slightly above, a lime-green radio beacon light beside them, a ruined city grid below lit by a dusk sky, "
    "strong central composition readable at 48 pixels, dark charcoal and olive palette with one lime-green accent. "
    + STYLE
)

FX_6 = {
    "fx-lightning": "A single jagged branching lightning bolt, bright white-blue core with a soft electric glow, vertical, game effect sprite.",
    "fx-dust": "A single soft low puff of beige dust kicked up from the ground seen from above, wispy edges, game effect sprite.",
    "fx-glow": "A single soft round warm lamp light glow seen from above, bright pale yellow center fading smoothly to nothing, game effect sprite.",
}

RAIN = (
    "Seamless tileable texture: thin diagonal white rain streaks of varied length on a pure black background, "
    "slanted about 15 degrees, even density, no objects, fills the frame edge to edge."
)

# ---------------------------------------------------------------- lot 7

BASE_PROPS_7 = {
    "map-watchtower": "A small square wooden watchtower seen from directly above: plank platform with a corrugated metal roof corner, sandbags, a ladder.",
    "map-workshop": "A small improvised workshop shed seen from directly above: corrugated metal roof, workbench, tools, scrap metal and a vice outside.",
    "map-infirmary": "A small field infirmary tent seen from directly above: white canvas tent with a plain red cross on the roof, two cots beside it.",
    "map-garden": "A small rectangular vegetable garden plot seen from directly above: rows of green crops in dark soil, a watering can, a wooden border.",
    "map-generator": "A small diesel power generator seen from directly above: olive metal casing, fuel jerrycans, coiled black cables, a small amber lamp.",
    "map-radio": "A small radio station seen from directly above: a lattice antenna mast base with guy wires, a crate with a field radio, a lime-green light.",
}

# ---------------------------------------------------------------- lot 8

EVENTS_8 = {
    "evt-wave": ("1536x1024", "A horde of infected silhouettes advancing across an empty suburban street at dusk toward a lit survivor palisade, red sky."),
    "evt-nest": ("1536x1024", "A destroyed infected nest in a ruined garage burning down, survivors with flashlights walking away, smoke rising, no gore."),
    "evt-rescue": ("1536x1024", "A survivor helping an exhausted civilian through the gate of a fortified palisade at night, warm lamp light, relief."),
    "evt-dawn": ("1536x1024", "Dawn over a fortified survivor compound: guards relieved on a watchtower, a gardener harvesting vegetables, soft golden light."),
}

# ---------------------------------------------------------------- lot 9

NPCS_9 = {
    "npc-guard": "An original adult survivor sentry with a hunting rifle slung on the back, hands free, dark blue padded vest, "
                 "grey beanie, lime-green armband on the left arm.",
    "npc-medic": "An original adult survivor field medic, hands free, white jacket with a plain red cross patch on the back, "
                 "medical satchel, short dark hair.",
    "npc-worker": "An original adult survivor engineer carrying nothing, hands free, orange work overalls, yellow hard hat, "
                  "tool belt around the waist.",
}

# ---------------------------------------------------------------- lot 10

CROWS_10 = {
    "fx-crow-up": "A single black crow flying, seen from directly above, wings raised high and folded upward toward the body, head to the top, game sprite.",
    "fx-crow-down": "A single black crow flying, seen from directly above, wings fully spread wide horizontally, head to the top, game sprite.",
}

# ---------------------------------------------------------------- lot 11

TRACKS_11 = {
    "fx-footprints": "A single pair of muddy boot prints side by side on the ground seen from directly above, left and right sole, toes to the top, dark brown mud, game decal.",
    "fx-tyre": "A short straight segment of two parallel muddy tyre tracks seen from directly above, running vertically, dark brown mud tread pattern, game decal.",
}

# ---------------------------------------------------------------- lot 13 : vue immersive

UPRIGHT = (
    "Full-body character sprite for a third-person tilted game camera: figure standing upright, seen whole from "
    "head to feet with the camera slightly above (about 20 degrees), centered with generous empty margin, feet near "
    "the bottom, legs slightly apart with both feet visible, arms clearly separated from the torso, uniform soft "
    "light, no cast shadow, no ground, no scenery. " + STYLE + " " + CHROMA
)

UPRIGHT_13 = {
    "up-player-back": "Seen from behind (back view): " + ACTORS["player"].replace("muzzle pointing to the top", "carbine held low across the body"),
    "up-player-front": "Seen from the front: " + ACTORS["player"].replace("muzzle pointing to the top", "carbine held low across the body"),
    **{f"up-{name}": "Seen from the front, facing the viewer: " + desc for name, desc in ACTORS.items() if name != "player"},
}

# Lot 20 : survivants de la base debout dans la vue immersive.
UPRIGHT_20 = {f"up-{name[4:]}": "Seen from the front, facing the viewer: " + desc for name, desc in NPCS_9.items()}

SKY_13 = {
    "sky-clouds": (
        "A wide seamless band of soft drifting overcast clouds, painterly, light grey and white clouds only on a pure "
        "black background, no sun, no ground, no birds, no text. The left and right edges must tile seamlessly."
    ),
}

SKYLINE_13 = (
    "A wide distant horizon silhouette of an abandoned contemporary European suburb seen from far away: low ruined "
    "houses, bare trees, a water tower, power pylons, a few smoke columns, all as dark muted olive-charcoal silhouettes "
    "in the bottom third of the image, flat atmospheric haze, nothing in the upper two thirds. " + CHROMA
)

# ---------------------------------------------------------------- lot 17 : sol vectoriel et arbres

GROUND_17 = {
    "tex-grass": "Seamless tileable texture seen from directly above: neglected city park lawn, uneven olive and yellowed grass with a few clover patches and fallen leaves. Even lighting, no objects, fills the whole frame edge to edge.",
    "tex-paving": "Seamless tileable texture seen from directly above: worn grey concrete sidewalk slabs in a regular grid of about four by four slabs, hairline cracks, dust and small stains. Even lighting, fills the whole frame edge to edge.",
    "tex-water": "Seamless tileable texture seen from directly above: dark murky still harbour water, deep blue-green with faint ripples and soft highlights. Even lighting, fills the whole frame edge to edge.",
}

TREE = (
    "Single full tree standing upright for a third-person tilted game camera, seen from the side with the camera "
    "slightly above (about 20 degrees), whole tree from roots to crown centered with generous empty margin, trunk "
    "base near the bottom center, uniform soft light, no cast shadow, no ground, no grass, no scenery. " + STYLE + " " + CHROMA
)

TREES_17 = {
    "up-tree-plane": "Subject: a tall Mediterranean plane tree (platanus) with a mottled grey-olive trunk and a broad dusty green crown.",
    "up-tree-pine": "Subject: an umbrella stone pine with a slender leaning reddish trunk and a flat wide dark green crown.",
    "up-tree-bare": "Subject: a dead leafless deciduous tree with twisted bare grey branches.",
}
