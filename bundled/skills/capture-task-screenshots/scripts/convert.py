"""Convert one inspected capture to full-size WebP using cwebp."""

import argparse
from pathlib import Path
import shutil
import subprocess
import tempfile


def convert(source, output):
    encoder = shutil.which("cwebp")
    if encoder is None:
        raise ValueError("cwebp is required. On macOS, install it with brew install webp.")
    if not source.is_file() or source.suffix.lower() not in {".png", ".jpg", ".jpeg"}:
        raise ValueError("Provide an existing PNG or JPEG capture.")
    if output.suffix.lower() != ".webp":
        raise ValueError("Output must end in .webp.")

    output.parent.mkdir(parents=True, exist_ok=True)
    source_size = source.stat().st_size
    with tempfile.TemporaryDirectory(dir=output.parent) as directory:
        quality = Path(directory) / "quality.webp"
        subprocess.run(
            [encoder, "-quiet", "-q", "100", str(source), "-o", str(quality)],
            check=True,
        )
        chosen = quality
        if quality.stat().st_size >= source_size:
            lossless = Path(directory) / "lossless.webp"
            subprocess.run(
                [encoder, "-quiet", "-z", "6", str(source), "-o", str(lossless)],
                check=True,
            )
            chosen = min((lossless, quality), key=lambda file: file.stat().st_size)
        chosen.replace(output)
    print(f"{output} ({source_size:,} → {output.stat().st_size:,} bytes)")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("source", type=Path)
    parser.add_argument("output", type=Path)
    args = parser.parse_args()
    try:
        convert(args.source.resolve(), args.output.resolve())
    except (ValueError, OSError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"{error}\n")


if __name__ == "__main__":
    main()
