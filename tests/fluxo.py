from playwright.sync_api import sync_playwright
import os
with sync_playwright() as w:
 b=w.chromium.launch(executable_path=os.environ.get('CHROMIUM'),args=['--no-sandbox'])
 p=b.new_page(viewport={'width':1320,'height':880},device_scale_factor=1.5)
 p.on('pageerror',lambda e:print(e))
 p.set_default_timeout(1800)
 p.goto('http://127.0.0.1:3914/')
 def click(s):p.get_by_text(s,exact=False).first.click()
 click('Simular recebimento');p.click('#route')
 p.select_option('#act',index=1);p.fill('#msg','Teste');p.click('#commit')
 p.on('dialog',lambda d:d.accept('OK'));click('Simular retorno')
 p.fill('#msg','Revisar às 14h');p.click('#commit');click('Fechar');click('Huddle diária');click('Ampliação de leitos')
 p.select_option('#act',index=2);p.fill('#msg','1234');p.click('#commit');click('Fechar');click('Diretoria');click('Respondidos');click('Ampliação de leitos');assert '1234' in p.inner_text('dialog')
 click('Fechar');click('Reiniciar');p.set_viewport_size({'width':375,'height':800});print(p.evaluate('document.body.scrollWidth'))
 click('Novo ofício')
 for k,v in [('num','223/26'),('title','Pedido de teste'),('next','Revisar')]:p.fill('#'+k,v)
 p.click('#register button')
 p.select_option('#act',index=3);p.fill('#msg','Autorizar verba');p.click('#commit');click('Fechar');p.reload();click('Diretoria')
 assert 'Autorizar verba' in p.inner_text('#rows')
 click('Pedido de teste');p.select_option('#act',index=4);p.fill('#msg','Autorizado');p.click('#commit');click('Fechar')
 assert 'Autorizado' in p.inner_text('#rows')
 assert p.evaluate('document.body.scrollWidth')==375
 print('ok')
