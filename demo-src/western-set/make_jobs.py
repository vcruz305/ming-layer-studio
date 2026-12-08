import json, pathlib
A = ("Photorealistic cinematic photograph of an outdoor theatrical film set at golden hour, shot on a full-frame camera with a 35 mm lens, "
     "natural soft light. In the background, a hand-painted canvas backdrop of a pink and blue sunset sky with visible fabric folds and brush texture, "
     "and rolling green hills beyond it. The meadow floor is mossy green grass with clusters of pink wildflowers. "
     "On the left, a large weathered sandstone boulder with a smaller rock lying beside it; resting on top of the large boulder is a worn brown leather cowboy hat, "
     "a separate object, fully visible with clear space around its brim. On the right, a tan leather western saddle rests on a flat rock. "
     "In the centre stands a young adult person, full body, facing the camera, wearing a long embroidered tan suede coat over a dark shirt, dark trousers and brown leather boots. "
     "The long coat sleeves hang down over the wrists so no hands are visible; the face is calm, natural and clearly rendered. "
     "Rich colour, high detail, realistic texture on suede, leather, stone and moss. 16:9 landscape composition. No text, no logos, no watermarks.")
B = ("Photorealistic cinematic photograph of an outdoor theatrical film set at golden hour, shot on a full-frame camera with a 35 mm lens, "
     "soft natural light. Behind the scene, a hand-painted canvas backdrop shows a pink and blue sunset sky with visible fabric folds, with green rolling hills in the distance. "
     "The ground is a mossy meadow with pink wildflowers. Left foreground: a big sandstone boulder and a smaller rock beside it. "
     "A worn brown leather cowboy hat rests on top of the big boulder, as its own separate object, clearly visible and not touching anything else. "
     "Right side: a tan leather western saddle sits on a rock. "
     "Centre: a young person stands full body, facing the camera, in a long embroidered tan suede coat, dark shirt, boots. Sleeves cover the hands completely, no hands visible. "
     "Rich colour, high detail, realistic textures. 16:9 widescreen. No text, no logos, no watermarks.")
cands = [
    dict(name="d1_western_s42", seed=42, prompt_variant="A", prompt=A),
    dict(name="d1_western_s7", seed=7, prompt_variant="A", prompt=A),
    dict(name="d1_western_s123", seed=123, prompt_variant="B", prompt=B),
]
for c in cands:
    job = dict(prompt=c["prompt"], width=2560, height=1440, seed=c["seed"], steps=12, cfg=1.0)
    pathlib.Path(c["name"] + ".json").write_text(json.dumps(job, ensure_ascii=False, indent=1) + "\n")
pathlib.Path("candidates_round1.json").write_text(json.dumps(cands, ensure_ascii=False, indent=1) + "\n")
print("ok", [len(c["prompt"]) for c in cands])
