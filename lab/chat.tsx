import '@fontsource-variable/nunito'
import './index.css'
import {createRoot} from 'react-dom/client'
import {useState} from 'react'
import { ConversationControl } from './mexerica/skyberga/ConversationControl'
import { ThemeProvider } from './hooks/ThemeProvider'

function Chat(){
  const [messages,setMessages] = useState<string[]>([])
  const send = (text:string) => {
    setMessages(prev=>[...prev,text])
    console.info('test-request', JSON.stringify(text))
    return true
  }
  return <main>
    <ConversationControl teamId="team" conversationId="chat" send={send} />
    {messages.map((m,i)=><p key={i} data-message>{m}</p>)}
    <output id="answer" />
  </main>
}
createRoot(document.getElementById('root')!).render(<ThemeProvider isolated><Chat /></ThemeProvider>)
