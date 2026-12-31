// A one-page, ASCII-only PDF for checking the configured save directory.
// Generated locally on demand. No network requests or queue entries.
export function sample(doi='10.1000/tld-check'){
 const title='TLD Offline Save Check'
 const stream='BT /F1 18 Tf 72 710 Td ('+title+') Tj 0 -35 Td (DOI: '+doi+') Tj 0 -35 Td (Local test file. Safe to delete.) Tj ET'
 const objects=[
  '<< /Type /Catalog /Pages 2 0 R >>',
  '<< /Type /Pages /Count 1 /Kids [3 0 R] >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << /Font << /F1 4 0 R >> >> /Contents 5 0 R >>',
  '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>',
  '<< /Length '+stream.length+' >>\nstream\n'+stream+'\nendstream'
 ]
 let data='%PDF-1.4\n',table='xref\n0 6\n0000000000 65535 f \n'
 objects.forEach((v,i)=>{
  table+=String(data.length).padStart(10,'0')+' 00000 n \n'
  data+=(i+1)+' 0 obj\n'+v+'\nendobj\n'
 })
 data+=table+'trailer\n<< /Size 6 /Root 1 0 R >>\nstartxref\n'+data.length+'\n%%EOF\n'
 return {title,doi,bytes:new TextEncoder().encode(data)}
}
