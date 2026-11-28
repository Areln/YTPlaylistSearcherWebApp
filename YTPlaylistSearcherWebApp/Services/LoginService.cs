using Microsoft.AspNetCore.Identity;
using System.Security.Cryptography;
using System.Text;
using YTPlaylistSearcherWebApp.Controllers;
using YTPlaylistSearcherWebApp.Data;
using YTPlaylistSearcherWebApp.DTOs;
using YTPlaylistSearcherWebApp.Models;
using YTPlaylistSearcherWebApp.Repositories;

namespace YTPlaylistSearcherWebApp.Services
{
    public class LoginService : ILoginService
    {
        private readonly ILoginRepository _loginRepository;
        private readonly IPasswordHasher<User> _passwordHasher;

        public LoginService(ILoginRepository loginRepository, IPasswordHasher<User> passwordHasher)
        {
            _loginRepository = loginRepository;
            _passwordHasher = passwordHasher;
        }

        private static bool VerifyLegacyPassword(string password, Userauthentication auth)
        {
            var digest = SHA256.HashData(Encoding.UTF8.GetBytes(password + auth.PasswordSalt));
            var expected = Encoding.UTF8.GetBytes(Convert.ToHexString(digest).ToLowerInvariant());
            return CryptographicOperations.FixedTimeEquals(expected, Encoding.UTF8.GetBytes(auth.Password));
        }

        public async Task<UserDTO> AttemptLogin(YTPSContext context, LoginModel loginData)
        {
            var user = await _loginRepository.GetUserByUserNameThenEmail(context, loginData);

            if (user == null || user.AccountStatusNavigation.StatusName != "Active")
            {
                return null;
            }

            var auth = user.AuthenticationNavigation;
            var legacy = !string.IsNullOrEmpty(auth.PasswordSalt);
            var result = legacy
                ? (VerifyLegacyPassword(loginData.Password, auth) ? PasswordVerificationResult.SuccessRehashNeeded : PasswordVerificationResult.Failed)
                : _passwordHasher.VerifyHashedPassword(user, auth.Password, loginData.Password);
            if (result != PasswordVerificationResult.Failed)
            {
                if (result == PasswordVerificationResult.SuccessRehashNeeded)
                {
                    auth.Password = _passwordHasher.HashPassword(user, loginData.Password);
                    auth.PasswordSalt = string.Empty;
                }
                var userDto = new UserDTO
                {
                    UserID = user.Id,
                    UserName = user.UserName,
                    ProfilePicture = user.ProfilePicture,
                    Role = user.RoleNavigation.RoleName,
                };

                return userDto;
            }

            return null;
        }

        public async Task SaveSession(YTPSContext context, int userId, string sessionHash, DateTime expires)
        {
            await _loginRepository.SaveSession(context, userId, sessionHash, expires);
            await context.SaveChangesAsync();
        }

        public async Task<UserDTO> SubmitRegistration(YTPSContext context, LoginModel loginData)
        {
            var user = await _loginRepository.GetUserByUserNameThenEmail(context, loginData);
            if (user == null)
            {

                user = new User
                {
                    UserName = loginData.UserName,
                    Email = loginData.Email,
                    AccountStatusNavigation = context.Accountstatuses.Where(x => x.StatusName == "Active").First(),
                    RoleNavigation = context.Roles.Where(x => x.RoleName == "Standard").First(),
                    AuthenticationNavigation = new Userauthentication
                    {
                        PasswordSalt = string.Empty,
                    }
                };

                user.AuthenticationNavigation.Password = _passwordHasher.HashPassword(user, loginData.Password);
                user = await _loginRepository.AddAccount(context, user);
                await context.SaveChangesAsync();

                return new UserDTO
                {
                    UserID = user.Id,
                    UserName = user.UserName,
                    ProfilePicture = user.ProfilePicture,
                    Role = user.RoleNavigation.RoleName,
                };
            }

            return null;
        }
    }

    public interface ILoginService
    {
        Task<UserDTO> AttemptLogin(YTPSContext context, LoginModel loginData);
        Task<UserDTO> SubmitRegistration(YTPSContext context, LoginModel loginData);
        Task SaveSession(YTPSContext context, int userId, string sessionHash, DateTime expires);
    }

    public class LoginModel
    {
        public int Id { get; set; }
        public string? UserName { get; set; }
        public string? Email { get; set; }
        public string? Password { get; set; }
    }
}
