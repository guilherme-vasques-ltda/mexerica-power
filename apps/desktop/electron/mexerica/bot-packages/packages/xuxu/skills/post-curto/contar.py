# Counts a post the way X does (docs.x.com, "Counting Characters", read 2026-12-31).
# Use: python3 contar.py post.txt   (a line with only --- separates the posts of a thread)
import re
import sys
import unicodedata

URL = re.compile(
    r"(?:https?://[!-~\u00c0-\u024f]+"
    r"|(?<![@\w.-])(?:[A-Za-z0-9-]+\.)+"
    r"(?:com|net|org|br|pt|io|co|app|dev|ai|me|gov|edu|info|tv|xyz|shop|store|online|site|blog)"
    r"(?![A-Za-z0-9-])(?:/[!-~\u00c0-\u024f]*)?)"
    r"""(?<![.,;:!?'")\]}])""",
    re.IGNORECASE,
)


def emoji(c):
    return 0x1F000 <= c <= 0x1FAFF or 0x2190 <= c <= 0x2BFF


def light(c):
    return c <= 4351 or 8192 <= c <= 8205 or 8208 <= c <= 8223 or 8242 <= c <= 8247


def weigh(text):
    codes = [ord(ch) for ch in text] + [0, 0]
    total, i, after_emoji = 0, 0, False
    while i < len(codes) - 2:
        c, nxt = codes[i], codes[i + 1]
        keycap = chr(c) in "0123456789#*" and (nxt == 0x20E3 or (nxt == 0xFE0F and codes[i + 2] == 0x20E3))
        flag = 0x1F1E6 <= c <= 0x1F1FF and 0x1F1E6 <= nxt <= 0x1F1FF
        if keycap or flag or (c in (0xA9, 0xAE) and nxt == 0xFE0F):
            total, after_emoji = total + 2, True
            i += 3 if keycap and nxt == 0xFE0F else 2
            continue
        if c == 0xFE0F or 0xE0020 <= c <= 0xE007F or (after_emoji and 0x1F3FB <= c <= 0x1F3FF):
            i += 1
            continue
        if after_emoji and c == 0x200D and emoji(nxt):
            i += 2
            continue
        total += 1 if light(c) else 2
        after_emoji = emoji(c)
        i += 1
    return total


def length(post):
    text = unicodedata.normalize("NFC", post).strip()
    links = len(URL.findall(text))
    return weigh(URL.sub("", text)) + 23 * links


def main(path):
    with open(path, encoding="utf-8-sig") as source:
        posts = re.split(r"(?m)^---[ \t]*$", source.read().replace("\r\n", "\n"))
    for number, post in enumerate(posts, 1):
        size = length(post)
        over = f" (passa {size - 280})" if size > 280 else ""
        print(f"{number}: {size} de 280{over}")


if __name__ == "__main__":
    main(sys.argv[1])
