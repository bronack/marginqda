# Makes wrapped.pdf: a transcript page whose sentences wrap across printed lines,
# the case Steve found where every PDF line break was kept as a hard break.
# Run from this folder: python3 make-wrapped-pdf.py
lines = [  # (y, size, text)
    (740, 16, 'Interview 7'),
    (712, 11, 'Interviewer: Can you tell me about your research methods?'),
    (698, 11, 'Participant: Interviews were our primary method for'),
    (684, 11, 'qualitative data'),
    (670, 11, 'collection. We also kept field notes during every'),
    (656, 11, 'visit.'),
    (628, 11, 'Field notes were typed the same evening and'),
    (614, 11, 'shared with the second coder.'),
]
ops = ['BT']
for y, size, text in lines:
    t = text.replace('\\', '\\\\').replace('(', '\\(').replace(')', '\\)')
    ops.append('/F1 %d Tf 1 0 0 1 72 %d Tm (%s) Tj' % (size, y, t))
ops.append('ET')
stream = '\n'.join(ops).encode('latin-1')
objs = [
    b'<< /Type /Catalog /Pages 2 0 R >>',
    b'<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    b'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
    b'<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
    b'<< /Length %d >>\nstream\n' % len(stream) + stream + b'\nendstream',
]
out = bytearray(b'%PDF-1.4\n')
offsets = []
for i, body in enumerate(objs, 1):
    offsets.append(len(out))
    out += b'%d 0 obj\n' % i + body + b'\nendobj\n'
xref = len(out)
out += b'xref\n0 %d\n0000000000 65535 f \n' % (len(objs) + 1)
for o in offsets:
    out += b'%010d 00000 n \n' % o
out += b'trailer\n<< /Size %d /Root 1 0 R >>\nstartxref\n%d\n%%%%EOF\n' % (len(objs) + 1, xref)
open('wrapped.pdf', 'wb').write(out)
