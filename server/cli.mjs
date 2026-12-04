// Command-line account management, for use on the server when the web admin is not available.
//   node server/cli.mjs list
//   node server/cli.mjs add <username> [显示名称]      (prints a generated password)
//   node server/cli.mjs reset <username>               (prints a new password, signs the user out)
//   node server/cli.mjs disable|enable|delete <username>
//   node server/cli.mjs secret                          (prints a random SESSION_SECRET)
import { randomBytes } from 'node:crypto';
import { createUser, deleteUser, listUsers, updateUser } from './users.mjs';
import { generatePassword } from './auth.mjs';

const [command, username, ...rest] = process.argv.slice(2);
const usage = () => { console.log('用法：node server/cli.mjs list | add <用户名> [名称] | reset <用户名> | disable <用户名> | enable <用户名> | delete <用户名> | secret'); process.exit(1); };

try {
  if (command === 'secret') console.log(randomBytes(32).toString('base64url'));
  else if (command === 'list') {
    const users = await listUsers();
    if (!users.length) console.log('还没有账号。');
    for (const user of users) console.log(`${user.disabled ? '✗' : '✓'} ${user.username.padEnd(20)} ${user.name || ''}  最近登录：${user.lastLoginAt || '从未'}`);
  } else if (!username) usage();
  else if (command === 'add') {
    const password = generatePassword();
    await createUser({ username, name: rest.join(' '), password });
    console.log(`已创建 ${username}，初始密码：${password}`);
  } else if (command === 'reset') {
    const password = generatePassword();
    await updateUser(username, { password });
    console.log(`已重置 ${username} 的密码：${password}（原有登录已失效）`);
  } else if (command === 'disable' || command === 'enable') {
    await updateUser(username, { disabled: command === 'disable' });
    console.log(`已${command === 'disable' ? '停用' : '启用'} ${username}`);
  } else if (command === 'delete') {
    await deleteUser(username);
    console.log(`已删除 ${username}`);
  } else usage();
} catch (error) {
  console.error(error.message);
  process.exit(1);
}
