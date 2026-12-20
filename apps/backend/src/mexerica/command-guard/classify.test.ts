import { describe, expect, test } from 'bun:test'

import { classifyCommand, classifyToolCall } from './classify'

const catastrophic = [
  'rm -rf /',
  'rm -rf /*',
  'sudo rm -rf --no-preserve-root /',
  'rm -fr ~',
  'rm -rf ~/',
  'rm -rf ~/*',
  'rm -rf $HOME',
  'rm -rf "${HOME}/"',
  'rm -r /etc',
  'rm -R /usr/local',
  'rm --recursive /var',
  'rm -rf /System',
  'rm -rf /Users/ana',
  'rm -rf /home/ana/',
  '/bin/rm -rf /Applications',
  'cd /tmp && rm -rf /',
  'echo ok; \\rm -rf /',
  'bash -c "rm -rf /"',
  "sh -c 'cd / && rm -rf *' || true",
  'echo $(rm -rf ~)',
  'echo `rm -rf /etc`',
  'xargs rm -rf /home',
  'mkfs.ext4 /dev/sdb1',
  'dd if=/dev/zero of=/dev/sda bs=1M',
  'dd if=img of=/dev/nvme0n1',
  'cat image.iso > /dev/disk2',
  'wipefs -a /dev/sdb',
  'diskutil eraseDisk APFS Empty disk2',
  'git push --force',
  'git push -f origin main',
  'git -C repo push origin +main',
  'git push --mirror backup',
  'gh repo delete owner/repo --yes',
  'psql -c "DROP DATABASE prod"',
  "mysql -e 'drop schema app'",
  'mongosh --eval "db.dropDatabase()"',
  ':(){ :|:& };:',
  'chmod -R 777 /',
  'sudo chown -R me /usr',
  'aws s3 rb s3://bucket --force',
  'aws ec2 terminate-instances --instance-ids i-1',
  'gcloud projects delete my-project',
  'az group delete --name rg',
  'terraform destroy -auto-approve',
  'terraform apply -destroy',
  'kubectl delete ns production',
  'kubectl delete pods --all',
  'format C:',
  'Remove-Item -Recurse -Force C:\\',
  'rd /s /q C:\\',
  'del /s /q C:\\*',
  'rm -rf \\\n/',
  'cd / && rm -rf *',
  'cd && rm -rf .',
]

const ordinary = [
  'rm -rf ./build',
  'rm -rf node_modules',
  'rm -rf /home/ana/proj/build',
  'rm -rf /Users/ana/code/app/dist',
  'rm -rf ~/proj/build',
  'rm -rf "$TMPDIR/cache"',
  'rm file.txt /etc/hosts.bak',
  'rm -rf *',
  'git push --force-with-lease',
  'git push origin main',
  'git push -u origin feature',
  'dd if=a of=b.img',
  'dd if=/dev/zero of=/dev/null count=1',
  'git commit -m "drop database na doc"',
  'echo "DROP DATABASE" > notes.sql',
  'chmod -R 755 ./dist',
  'chmod 644 /etc/hosts',
  'kubectl delete pod web-1',
  'terraform plan',
  'aws s3 rm s3://bucket/key',
  'gh repo view owner/repo',
  'diskutil list',
  'ls -la /',
  'mkdir -p ~/proj && cd ~/proj',
  'Remove-Item -Recurse .\\build',
  'npm run format',
  'cd ~/proj && rm -rf *',
]

describe('classifyCommand', () => {
  test('has a table of at least 40 cases', () => {
    expect(catastrophic.length + ordinary.length).toBeGreaterThanOrEqual(40)
  })

  test.each(catastrophic)('stops %s', (command) => {
    const verdict = classifyCommand(command)

    expect(verdict).toEqual({ catastrophic: true, reason: expect.any(String) })
  })

  test.each(ordinary)('lets %s through', (command) => {
    expect(classifyCommand(command)).toEqual({ catastrophic: false })
  })
})

describe('classifyToolCall', () => {
  test('reads the command of the computer tools', () => {
    expect(classifyToolCall('local_exec', { command: 'rm -rf /' }).catastrophic).toBe(true)
    expect(classifyToolCall('local_exec', { command: 'ls' }).catastrophic).toBe(false)
    expect(
      classifyToolCall('local_terminal', { action: 'write', data: 'rm -rf ~' }).catastrophic,
    ).toBe(true)
    expect(
      classifyToolCall('local_terminal', { action: 'read', data: 'rm -rf ~' }).catastrophic,
    ).toBe(false)
  })

  test('reads a native shell command, as a string or as words', () => {
    expect(classifyToolCall(null, { command: 'git push -f' }).catastrophic).toBe(true)
    expect(classifyToolCall(null, { command: ['bash', '-lc', 'rm -rf /'] }).catastrophic).toBe(true)
    expect(classifyToolCall(null, { command: ['git', 'status'] }).catastrophic).toBe(false)
  })

  test('a native shell call without a readable command is stopped', () => {
    expect(classifyToolCall(null, { command: { script: 'x' } }).catastrophic).toBe(true)
    expect(classifyToolCall(null, {}, 'Bash').catastrophic).toBe(true)
    expect(classifyToolCall(null, { path: 'a.txt' }).catastrophic).toBe(false)
  })

  test('deleting a Box is stopped, stopping it is not', () => {
    expect(classifyToolCall('update_box', { deviceId: 'b', action: 'delete' }).catastrophic).toBe(
      true,
    )
    expect(classifyToolCall('update_box', { deviceId: 'b', action: 'stop' }).catastrophic).toBe(
      false,
    )
  })

  test('other tools are not read', () => {
    expect(classifyToolCall('channel_post', { text: 'rm -rf /' }).catastrophic).toBe(false)
  })
})
