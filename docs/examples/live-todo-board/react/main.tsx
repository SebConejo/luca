import { createRoot } from 'react-dom/client'
import container from 'luca/web'
import { ContainerProvider } from 'luca/react'
import { App } from './App'
import './todoStore'   // registers the store on the container

createRoot(document.getElementById('root')!).render(
  <ContainerProvider container={container}>
    <App />
  </ContainerProvider>
)

// Outside React, so a remount does not start it twice.
container.feature('todoStore').start()
