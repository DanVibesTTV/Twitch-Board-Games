# 3D model credits

These models come from Sketchfab. `games/megacity/credits.html` shows them to
players (linked from the Rules Showcase); keep the two in step. The original licence files are in `licenses/`.

The apartments (`apartments.glb`) are DanVibesTTV's own models, made in Blender.

The city is made for this game, without parts of the models below: buildings and tower kit
(`city-plaza.glb`), megastructure, streets, commercial buildings, monorail and track, cargo truck,
walker, streetlights and path lights.

| Used for | Model | Author | Licence |
| --- | --- | --- | --- |
| Player pawns (`pawn-bot.glb`) | [FREE CHARACTER BOT BLAST R-325 BY Oscar CREATIVO](https://sketchfab.com/3d-models/free-character-bot-blast-r-325-by-oscar-creativo-7c3843d203aa4044ae38f7a74645b345) | [OSCAR CREATIVO](https://sketchfab.com/oscar_creativo) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Cybernetics drones (`drone.glb`) | [Animated Drone](https://sketchfab.com/3d-models/animated-drone-d47d61f8a78d4cce9f985ad7ade3e403) | [hartwelkisaka](https://sketchfab.com/hartwelkisaka) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Street traffic (`veh-carbubble.glb`) | [AIR BUBBLE Hover Vehicle](https://sketchfab.com/3d-models/air-bubble-hover-vehicle-6253e35a96e34bd58a4e4caae90fa4c4) | [VertaScan](https://sketchfab.com/VertaScan) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Street traffic (`veh-carhover.glb`) | [(FREE) Cyberpunk Hovercar](https://sketchfab.com/3d-models/free-cyberpunk-hovercar-3205b1075bb44ffc826bce0c2a04d74c) | [Karol Miklas](https://sketchfab.com/karolmiklas) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| Street traffic (`veh-carcountach.glb`) | [Sci-fi Hover Lamborghini Countach (Animated)](https://sketchfab.com/3d-models/sci-fi-hover-lamborghini-countach-animated-dc9f2251e00a465e9032226351d95e85) | [CGMeller](https://sketchfab.com/CGMeller) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Street traffic (`veh-carviper.glb / veh-carviper2.glb`) | [Upgraded Sci - Fi Viper](https://sketchfab.com/3d-models/upgraded-sci-fi-viper-568356109fb04d59bc66be12adbaccc5) | [Animated Fox 3D](https://sketchfab.com/Foxcatgaming2) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Plaza turret (`set-turret.glb`) | [Sci-Fi Turret Animated](https://sketchfab.com/3d-models/sci-fi-turret-animated-d855153c0e844a49b2ccf56c77f178b5) | [Berk Gedik](https://sketchfab.com/berkgedik) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Plaza cargo lift (`set-lift.glb`) | [Rigged Sci-Fi Lift - Mobile Platform - Elevator](https://sketchfab.com/3d-models/rigged-sci-fi-lift-mobile-platform-elevator-eb53f74f3a8942608925358cdc21ca3d) | [re1monsen](https://sketchfab.com/re1monsen) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Plaza hologram robot (`set-holobot.glb`) | [Robot Playground](https://sketchfab.com/3d-models/robot-playground-59fc99d8dcb146f3a6c16dbbcc4680da) | [Hadrien59](https://sketchfab.com/Hadrien59) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Traffic lights at the junctions (`prop-trafficlight.glb`) | [Kawaii Traffic Light](https://sketchfab.com/3d-models/kawaii-traffic-light-75d14e0ee35a4f559497032fd80bdc58) | [daftvid](https://sketchfab.com/daftvid) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |
| Billboards and posters (`prop-billboards.glb`) | [Talionis - Billboards](https://sketchfab.com/3d-models/talionis-billboards-575c1ca2613f4cadbcdd664d17a20f12) | [Max Wittig](https://sketchfab.com/WittigMax) | [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/) |

CC BY 4.0 asks for the title, author, source, licence and a note of changes. Changes made: scaled to board units, textures resized and stored as WebP,
meshes simplified, glowing parts recoloured per player; the street cars rebuilt as low-poly
shapes (68 triangles) wearing a small texture baked from the model ;
the bot got a walk animation, the drone keeps only its hover animation.

## Changing the models

The sources and the build tools (`models-src/`, `tools/models/`) live in
[Megacity Tycoon Standalone](https://github.com/DanVibesTTV/Megacity-Tycoon---Standalone). Build them
there and copy the `.glb` files from its `assets/models/` here.
