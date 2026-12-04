import os
import smtplib

# Credentials come from the environment, never from source:
#   export EMAIL_USERNAME=you@gmail.com
#   export EMAIL_PASSWORD=<gmail app password>
try:
    server = smtplib.SMTP_SSL("smtp.gmail.com", 465)
    server.ehlo()
    server.login(os.environ["EMAIL_USERNAME"], os.environ["EMAIL_PASSWORD"])
    print("Login successful!")
    server.quit()
except KeyError as e:
    print("Set the environment variable", e)
except Exception as e:
    print("Login failed with error:", e)
