import json, dataset
rows=[r for r in dataset.load() if r['voice'] in('Enceladus','Sulafat')]
json.dump([dict(takeId=r['takeId'],path=r['path']) for r in rows], open(dataset.R+'selector/takes.json','w'))
print(len(rows))
