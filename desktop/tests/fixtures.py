from pathlib import Path
import sys, zipfile
out=Path(sys.argv[1])
def fixture(name,doi):
    text='BT /F1 16 Tf 70 715 Td (Organizational Learning in Research Teams) Tj 0 -30 Td (DOI: '+doi+') Tj ET'
    objs=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
        '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>',
        f'<< /Length {len(text)} >>\nstream\n{text}\nendstream','<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>']
    p='%PDF-1.4\n'
    refs=[]
    for i,v in enumerate(objs):
        refs.append(len(p))
        p+=f'{i+1} 0 obj\n{v}\nendobj\n'
    pos=len(p)
    p+='xref\n0 6\n0000000000 65535 f \n'+''.join(f'{n:010d} 00000 n \n' for n in refs)
    p+=f'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n{pos}\n%%EOF\n'
    (out/name).write_bytes(p.encode())
fixture('good.pdf','10.1000/demo')
fixture('wrong.pdf','10.1000/not-this')
with zipfile.ZipFile(out/'records.xlsx','w') as f:
    f.writestr('xl/sharedStrings.xml','<sst><si><t>DOI</t></si><si><t>Title</t></si></sst>')
    f.writestr('xl/worksheets/sheet1.xml','<worksheet><sheetData><row><c r="A1" t="s"><v>0</v></c><c r="B1" t="s"><v>1</v></c></row><row><c r="A2" t="inlineStr"><is><t>10.1000/demo</t></is></c><c r="B2" t="inlineStr"><is><t>One &amp; Two</t></is></c></row></sheetData></worksheet>')
