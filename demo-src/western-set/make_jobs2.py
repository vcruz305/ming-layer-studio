import json, pathlib, re
base = json.loads(pathlib.Path("d1_western_s42.json").read_text())["prompt"]
person_old = re.search(r"In the centre stands .*?rendered\.", base).group(0)
C = ("In the centre stands a young adult person, full body, facing the camera, wearing a long embroidered tan suede coat over a dark shirt, dark trousers and brown leather boots, "
     "arms clasped behind the back so that the hands are completely hidden behind the body; no hands, fingers or gloves are visible; the face is calm, natural and clearly rendered.")
D = ("In the centre stands a young adult person, full body, facing the camera, wearing a long embroidered tan suede coat over a dark shirt, dark trousers and brown leather boots; "
     "both hands are hidden out of view inside the coat's deep side pockets, with no hands, fingers or gloves visible; the face is calm, natural and clearly rendered.")
variants = [("d1_w2_C_s42", 42, C), ("d1_w2_D_s42", 42, D), ("d1_w2_C_s7", 7, C)]
cands2 = []
for name, seed, person in variants:
    prompt = base.replace(person_old, person)
    assert prompt != base
    job = dict(prompt=prompt, width=2560, height=1440, seed=seed, steps=12, cfg=1.0)
    pathlib.Path(name + ".json").write_text(json.dumps(job, ensure_ascii=False, indent=1) + "\n")
    cands2.append(dict(name=name, seed=seed, prompt_variant=name.split("_")[2], prompt=prompt))
pathlib.Path("candidates2.json").write_text(json.dumps(cands2, ensure_ascii=False, indent=1) + "\n")
print([len(c["prompt"]) for c in cands2])
