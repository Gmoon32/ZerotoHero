"""Refresh the offline word classes from pinned data. Only run when updating the dictionary."""
import csv
import json
from pathlib import Path
import re
from urllib.request import urlopen

PUBLIC = Path(__file__).resolve().parents[1] / "packages/ui/public"
LEXICON = "FinNLP/en-lexicon/abfb02aaaebe57a546236cbb9db7c72c1210b238"
IDIOMS = "baiango/english_idioms/d47bfb40a3f76d0f08ba1867016c383d3c21c596"


def download(source, path):
    with urlopen(f"https://raw.githubusercontent.com/{source}/{path}", timeout=30) as response:
        return response.read().decode("utf-8-sig")


# Collapse inflections while retaining the source order for ambiguous words.
tags = {
    "N": "NN NNS", "V": "VB VBD VBG VBN VBP VBZ", "ADJ": "JJ JJR JJS",
    "ADV": "RB RBR RBS WRB EX", "PRON": "PRP WP WP$", "DET": "DT WDT PDT PRP$",
    "PREP": "IN TO", "CONJ": "CC", "INT": "UH", "NUM": "CD", "MOD": "MD",
    "PART": "RP",
}
classes = {tag: label for label, group in tags.items() for tag in group.split()}
source = download(LEXICON, "src/lexicon.ts")
entries = json.loads(source[source.index("{", source.index("const lexicon")):source.rindex("}") + 1])
words = {}
for word, value in entries.items():
    if not re.fullmatch(r"[a-z]+(?:[-'][a-z]+)*", word):
        continue
    labels = dict.fromkeys(classes[tag] for tag in value.split("|") if tag in classes)
    if labels:
        words[word] = "|".join(labels)

# Penn IN includes subordinating conjunctions as well as prepositions.
for word in "although because if unless whereas whether while though".split():
    words[word] = "CONJ"
words.update({"internet": "N", "english": "N|ADJ", "i": "PRON"})
# The lexicon stores n't as a separate token. Keep contractions intact on cards.
for word in "can't couldn't won't wouldn't shouldn't mustn't needn't mightn't shan't".split():
    words[word] = "MOD"
for word in "isn't aren't wasn't weren't don't doesn't didn't hasn't haven't hadn't".split():
    words[word] = "V"

for row in csv.reader(download(IDIOMS, "idioms.csv").splitlines()):
    if not row:
        continue
    phrase = row[0].split("}>>")[0].strip('{" .!?').lower().replace("’", "'")
    phrase = " ".join(phrase.split())
    if " " in phrase and re.fullmatch(r"[a-z][a-z ,'-]*", phrase):
        words[phrase] = "idiom"

licenses = []
for repo in (LEXICON, IDIOMS):
    name, revision = repo.rsplit("/", 1)
    licenses.append(f"https://github.com/{name}/tree/{revision}\n\n{download(repo, 'LICENSE.md').strip()}")
(PUBLIC / "licenses/english-pos.txt").write_text("\n\n".join(licenses) + "\n", encoding="utf-8", newline="\n")
(PUBLIC / "english-pos.json").write_text(
    json.dumps(words, sort_keys=True, separators=(",", ":")) + "\n", encoding="utf-8", newline="\n"
)
print(f"{len(words)} entries including {list(words.values()).count('idiom')} idioms")
