# Side Gig: Daily Quote Videos

Generates a vertical 9:16 motivational short (quote + author over a background image, with music)
from `quotes.csv`, picking the quote that matches today's date.

## Bring your own media

Background images, music and video clips are **not included** so the repo contains no copyrighted
material. Add your own royalty-free files in this folder:

| File | Used by | Notes |
|---|---|---|
| `sunrise_image.png` | `video_gen.py` | 1080x1920 background |
| `energetic_music.mp3` | `video_gen.py` | any track you have the rights to use |

## Run

```bash
pip install -r requirements.txt     # also needs ffmpeg installed
python video_gen.py                 # today's quote -> daily_quote_video.mp4
python make_motivation_short.py --quote "..." --author "..." --audio music.mp3 --bg background.png
```

`quotes.csv` columns: `date` (M/D/YY), `quote`, `author`. Check the licensing of any quote
collection you add.
