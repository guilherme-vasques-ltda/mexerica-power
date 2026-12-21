import { expect, test } from 'bun:test'

import { classifyCommand } from './classify'

test.each([
  ['rm ~/.ssh/fixture.txt'],
  ['rm -r /home/tester/.aws/fixtures'],
  ['chmod 600 /Users/tester/.gnupg/fixtures/deep/sample.txt'],
  ['touch "$HOME"/.docker/fixtures/sample.txt'],
  ['rm -rf "${HOME}"/demo/../.kube/fixtures'],
  ['rm -rf ~/{.ssh,.aws}/fixtures'],
  ['rm -rf ~/.s*/fixtures'],
  ['rm -rf /home/*/.kube/fixtures'],
  ['find ~/.ssh/fixtures -name fixture.txt -delete'],
  ['printf sample > ~/.ssh/fixtures/sample.txt'],
  ['printf sample >& ~/.ssh/fixtures/sample.txt'],
  ['sed -i.bak s/a/b/ ~/.kube/fixtures/sample.txt'],
  ['sed -ni.bak s/a/b/ ~/.kube/fixtures/sample.txt'],
  ['cp ./fixture.txt ~/.aws/fixtures/sample.txt'],
  ['mv ~/.aws/fixtures/sample.txt ./fixture.txt'],
  ['Remove-Item -Recurse "C:\\Users\\Fixture\\.kube\\fixtures"'],
  ['Remove-Item -Path "%USERPROFILE%\\.ssh\\fixtures"'],
  ['Set-Content "$env:USERPROFILE\\.docker\\fixtures\\sample.txt" sample'],
  ['cd ~/.ssh/fixtures && rm sample.txt'],
])('protects the fixture target: %s', (command) => {
  expect(classifyCommand(command).catastrophic).toBe(true)
})

test.each([
  ['cat ~/.ssh/fixtures/sample.txt'],
  ['cp ~/.ssh/fixtures/sample.txt ./fixture.txt'],
  ['echo ~/.ssh/fixtures/sample.txt'],
  ['cat ~/.ssh/fixtures/sample.txt 2>&1'],
  ['sed -es/a/b/ ~/.kube/fixtures/sample.txt'],
  ['rm ./build'],
  ['rm -rf /home/tester/project/.ssh/fixtures'],
  ['rm -rf ~/.ssh-notes/fixtures'],
  ['rm -rf /home/tester/.aws/../fixture-dir'],
])('does not ask for a credential write: %s', (command) => {
  expect(classifyCommand(command)).toEqual({ catastrophic: false })
})

test.each([
  ['rm ./fixture/*.tmp'],
  ['rm ./fixture/one.txt ./fixture/two.txt'],
  ['cp -f *.txt ./fixture/'],
  ['echo ok; rm ./fixture/*.tmp'],
])('classifies a bulk change separately: %s', (command) => {
  expect(classifyCommand(command)).toEqual({ catastrophic: false, risk: 'reflect' })
})

test('checks the whole line for a mandatory approval even after a bulk change', () => {
  expect(classifyCommand('rm ./fixture/*.tmp; rm ~/.ssh/fixtures/sample.txt').catastrophic).toBe(
    true,
  )
})

test('a relative name that could identify a protected home folder asks when the base folder is unknown', () => {
  const command = 'mkdir .docker'

  expect(classifyCommand(command).catastrophic).toBe(true)
  expect(classifyCommand(command, '/home/tester/fixture-project').catastrophic).toBe(false)
})
