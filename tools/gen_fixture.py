#!/usr/bin/env python3
import argparse
import random

parser = argparse.ArgumentParser()
parser.add_argument('--rows', type=int, required=True)
parser.add_argument('--out', required=True)
args = parser.parse_args()
rng = random.Random(2026)
with open(args.out, 'w', encoding='utf8', newline='') as f:
    f.write('id,name,city,amount,score,date,note\n')
    for i in range(args.rows):
        if not i or rng.random() >= .05:
            city = ' Roma ' if i % 17 else ''
            amount = f'{i % 10000}.50' if i % 11 else ''
            row = f'{i},Name {i % 5000},{city},{amount},{i % 101},2026-12-01,"note, item {i % 100}"\n'
        f.write(row)
